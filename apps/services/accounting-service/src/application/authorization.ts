import type { Request } from 'express';

export type AccountingOperation = 'accounting:valuation:read';
export type AuthorizedAccountingCaller = { siteIds: readonly string[] };

export interface AccountingAuthorizationPort {
  authorize(request: Request, operation: AccountingOperation, siteId: string): Promise<AuthorizedAccountingCaller | null>;
  check(): Promise<void>;
}

export class UnconfiguredAccountingAuthorization implements AccountingAuthorizationPort {
  async authorize(): Promise<AuthorizedAccountingCaller | null> { throw new Error('IAM integration is not configured'); }
  async check(): Promise<void> { throw new Error('IAM integration is not configured'); }
}
