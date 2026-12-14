import type { Request } from 'express';

export type AuthorizedDashboardCaller = { siteIds: readonly string[]; sourceToken?: string };

export interface DashboardAuthorizationPort {
  authorize(request: Request): Promise<AuthorizedDashboardCaller | null>;
  check(): Promise<void>;
}

export class UnconfiguredDashboardAuthorization implements DashboardAuthorizationPort {
  async authorize(): Promise<AuthorizedDashboardCaller | null> {
    throw new Error('IAM integration is not configured');
  }
  async check(): Promise<void> {
    throw new Error('IAM integration is not configured');
  }
}
