import type { Request } from 'express';
import type { SiteScope } from '../domain/audit-event.js';

export type AuditOperation = 'audit:read' | 'audit:verify' | 'audit:export';

export type AuthorizedCaller = {
  /** Set by the approved IAM/service-auth adapter, never trusted from request JSON. */
  sourceService?: string;
  principalId?: string;
  /** Set by IAM policy. 'all' means an explicitly authorized global scope. */
  siteScope: SiteScope;
};

export interface AuthorizationPort {
  authorize(request: Request, operation: AuditOperation): Promise<AuthorizedCaller | null>;
  check?(): Promise<void>;
}

export class UnconfiguredAuthorizationAdapter implements AuthorizationPort {
  async authorize(): Promise<AuthorizedCaller | null> {
    throw new Error('IAM integration is not configured');
  }
}

export class IamAuthorizationAdapter implements AuthorizationPort {
  constructor(private readonly options: { baseUrl: string; serviceCredential: string; timeoutMs: number }) {}

  async authorize(request: Request, operation: AuditOperation): Promise<AuthorizedCaller | null> {
    const bearer = request.header('authorization');
    if (!bearer?.startsWith('Bearer ')) return null;
    const response = await fetch(new URL('/v1/authorization/decisions', this.options.baseUrl), {
      method: 'POST',
      headers: {
        authorization: bearer,
        'x-service-credential': this.options.serviceCredential,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ operation }),
      signal: AbortSignal.timeout(this.options.timeoutMs),
    });
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new Error('IAM authorization request failed');
    const body: unknown = await response.json();
    if (!body || typeof body !== 'object') throw new Error('IAM authorization response is invalid');
    const decision = body as Record<string, unknown>;
    if (decision.decision === 'DENY') return null;
    if (decision.decision !== 'PERMIT' || typeof decision.principalId !== 'string'
      || !Array.isArray(decision.siteIds) || !decision.siteIds.every((site) => typeof site === 'string')
      || typeof decision.expiresAt !== 'string' || !Number.isFinite(Date.parse(decision.expiresAt))
      || Date.parse(decision.expiresAt) <= Date.now()) throw new Error('IAM authorization response is invalid');
    return { principalId: decision.principalId, siteScope: decision.siteIds as string[] };
  }

  async check(): Promise<void> {
    const response = await fetch(new URL('/health/ready', this.options.baseUrl), { signal: AbortSignal.timeout(this.options.timeoutMs) });
    if (!response.ok) throw new Error('IAM is not ready');
  }
}
