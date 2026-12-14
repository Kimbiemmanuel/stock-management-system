import type { DashboardPeriod, SourceSnapshot } from '../domain/dashboard.js';

export interface DashboardSourcePort {
  load(siteIds: string[], period: DashboardPeriod, sourceToken?: string): Promise<SourceSnapshot[]>;
  check(): Promise<void>;
}

export class UnconfiguredDashboardSource implements DashboardSourcePort {
  async load(): Promise<SourceSnapshot[]> {
    throw new Error('Source service integrations are not configured');
  }
  async check(): Promise<void> {
    throw new Error('Source service integrations are not configured');
  }
}
