import { buildDashboard, type DashboardPeriod, type SourceSnapshot } from '../domain/dashboard.js';
import type { DashboardSourcePort } from './dashboard-source.js';

export class GetDashboardUseCase {
  constructor(private readonly source: DashboardSourcePort, private readonly clock: () => Date = () => new Date()) {}

  async execute(input: { allowedSiteIds: readonly string[]; requestedSiteIds?: string[]; period: DashboardPeriod; sourceToken?: string }) {
    const allowed = new Set(input.allowedSiteIds);
    const siteIds = input.requestedSiteIds
      ? [...new Set(input.requestedSiteIds.filter((siteId) => allowed.has(siteId)))].sort()
      : [...allowed].sort();
    if (siteIds.length === 0) throw new Error('No authorized sites are available for this dashboard request');
    const snapshots: SourceSnapshot[] = await this.source.load(siteIds, input.period, input.sourceToken);
    return buildDashboard({ siteIds, period: input.period, snapshots, generatedAt: this.clock() });
  }
}
