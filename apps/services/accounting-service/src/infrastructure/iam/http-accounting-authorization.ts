import type { Request } from 'express';
import type { AccountingAuthorizationPort, AccountingOperation, AuthorizedAccountingCaller } from '../../application/authorization.js';

type IamDecision = { decision: 'PERMIT' | 'DENY'; principalId: string; siteIds: string[]; policyVersion: string; expiresAt: string };

export class HttpAccountingAuthorization implements AccountingAuthorizationPort {
  constructor(private readonly options: { decisionUrl: string; serviceCredential: string; timeoutMs: number; fetchImpl?: typeof fetch }) {}

  async authorize(request: Request, operation: AccountingOperation, siteId: string): Promise<AuthorizedAccountingCaller | null> {
    const bearer = request.header('authorization');
    if (!bearer?.startsWith('Bearer ')) return null;
    const response = await (this.options.fetchImpl ?? fetch)(this.options.decisionUrl, {
      method: 'POST',
      headers: { authorization: bearer, 'x-service-credential': this.options.serviceCredential, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ operation, requestedSiteIds: [siteId] }),
      signal: AbortSignal.timeout(this.options.timeoutMs),
    });
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new Error(`IAM authorization request failed with status ${response.status}`);
    const body = await response.json() as IamDecision;
    if (!validDecision(body)) throw new Error('IAM authorization response did not match the contract');
    if (Date.parse(body.expiresAt) <= Date.now() || body.decision !== 'PERMIT') return null;
    return { siteIds: body.siteIds };
  }

  async check(): Promise<void> {
    const response = await (this.options.fetchImpl ?? fetch)(new URL('/health/ready', this.options.decisionUrl), {
      headers: { 'x-service-credential': this.options.serviceCredential, accept: 'application/json' },
      signal: AbortSignal.timeout(this.options.timeoutMs),
    });
    if (!response.ok) throw new Error(`IAM readiness check failed with status ${response.status}`);
  }
}

function validDecision(value: unknown): value is IamDecision {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return (row.decision === 'PERMIT' || row.decision === 'DENY')
    && typeof row.principalId === 'string'
    && Array.isArray(row.siteIds) && row.siteIds.every((site) => typeof site === 'string')
    && typeof row.policyVersion === 'string'
    && typeof row.expiresAt === 'string' && Number.isFinite(Date.parse(row.expiresAt));
}
