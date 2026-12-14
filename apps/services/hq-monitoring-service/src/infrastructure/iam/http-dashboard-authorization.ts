import type { Request } from 'express';
import type { DashboardAuthorizationPort, AuthorizedDashboardCaller } from '../../application/authorization.js';

type IamOptions = {
  decisionUrl: string;
  serviceCredential: string;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
};

type AuthorizationDecision = {
  decision: 'PERMIT' | 'DENY';
  principalId: string;
  siteIds: string[];
  policyVersion: string;
  expiresAt: string;
};

export class HttpDashboardAuthorization implements DashboardAuthorizationPort {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: IamOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async authorize(request: Request): Promise<AuthorizedDashboardCaller | null> {
    const bearer = request.header('authorization');
    if (!bearer?.startsWith('Bearer ')) return null;
    const response = await this.fetchImpl(this.options.decisionUrl, {
      method: 'POST',
      headers: {
        authorization: bearer,
        'x-service-credential': this.options.serviceCredential,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({ operation: 'dashboard:read', requestedSiteIds: requestedSites(request) }),
      signal: AbortSignal.timeout(this.options.timeoutMs),
    });
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new Error(`IAM authorization request failed with status ${response.status}`);
    const body = await response.json() as AuthorizationDecision;
    if (!isDecision(body)) throw new Error('IAM authorization response did not match the contract');
    if (Date.parse(body.expiresAt) <= Date.now()) return null;
    if (body.decision !== 'PERMIT') return null;
    return { siteIds: body.siteIds, sourceToken: bearer };
  }

  async check(): Promise<void> {
    const healthUrl = new URL('/health/ready', this.options.decisionUrl).toString();
    const response = await this.fetchImpl(healthUrl, {
      headers: { 'x-service-credential': this.options.serviceCredential, accept: 'application/json' },
      signal: AbortSignal.timeout(this.options.timeoutMs),
    });
    if (!response.ok) throw new Error(`IAM readiness check failed with status ${response.status}`);
  }
}

function requestedSites(request: Request): string[] | undefined {
  const value = request.query?.siteIds;
  if (typeof value !== 'string') return undefined;
  return value.split(',').map((siteId) => siteId.trim()).filter(Boolean);
}

function isDecision(value: unknown): value is AuthorizationDecision {
  if (!value || typeof value !== 'object') return false;
  const decision = value as Record<string, unknown>;
  return (decision.decision === 'PERMIT' || decision.decision === 'DENY')
    && typeof decision.principalId === 'string'
    && Array.isArray(decision.siteIds) && decision.siteIds.every((siteId) => typeof siteId === 'string')
    && typeof decision.policyVersion === 'string'
    && typeof decision.expiresAt === 'string' && Number.isFinite(Date.parse(decision.expiresAt));
}
