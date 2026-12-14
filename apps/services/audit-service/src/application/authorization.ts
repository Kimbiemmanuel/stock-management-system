import type { Request } from 'express';
import type { SiteScope } from '../domain/audit-event.js';

export type AuditOperation = 'ingest' | 'read' | 'verify';

export type AuthorizedCaller = {
  /** Set by the approved IAM/service-auth adapter, never trusted from request JSON. */
  sourceService?: string;
  /** Set by IAM policy. 'all' means an explicitly authorized global scope. */
  siteScope: SiteScope;
};

export interface AuthorizationPort {
  authorize(request: Request, operation: AuditOperation): Promise<AuthorizedCaller | null>;
}

export class UnconfiguredAuthorizationAdapter implements AuthorizationPort {
  async authorize(): Promise<AuthorizedCaller | null> {
    throw new Error('IAM integration is not configured');
  }
}
