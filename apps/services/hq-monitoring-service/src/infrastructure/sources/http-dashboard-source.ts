import type { Logger } from 'pino';
import { z } from 'zod';
import type { DashboardPeriod, SourceName, SourceSnapshot } from '../../domain/dashboard.js';
import type { DashboardSourcePort } from '../../application/dashboard-source.js';

const metricSchema = z.object({
  siteId: z.string().min(1),
  code: z.string().min(1),
  definitionVersion: z.string().min(1),
  label: z.string().min(1),
  value: z.string().regex(/^-?\d+(\.\d+)?$/),
  unit: z.string().min(1),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  aggregation: z.enum(['SUM', 'NONE']),
}).strict();

const responseSchema = z.object({
  asOf: z.string().datetime({ offset: true }),
  status: z.enum(['CURRENT', 'STALE', 'PARTIAL']),
  metrics: z.array(metricSchema),
}).strict();

export type DashboardSourceUrls = Record<SourceName, string>;

export class HttpDashboardSource implements DashboardSourcePort {
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly urls: DashboardSourceUrls,
    private readonly serviceCredential: string,
    private readonly timeoutMs: number,
    private readonly logger: Pick<Logger, 'warn'>,
    fetchImpl?: typeof fetch,
  ) {
    this.fetchImpl = fetchImpl ?? fetch;
  }

  async load(siteIds: string[], period: DashboardPeriod, sourceToken?: string): Promise<SourceSnapshot[]> {
    return Promise.all((Object.keys(this.urls) as SourceName[]).map(async (source) => {
      try {
        const url = new URL('/v1/dashboard/metrics', this.urls[source]);
        url.searchParams.set('from', period.from.toISOString());
        url.searchParams.set('to', period.to.toISOString());
        for (const siteId of siteIds) url.searchParams.append('siteIds', siteId);
        const response = await this.fetchImpl(url, {
          headers: {
            accept: 'application/json',
            'x-service-credential': this.serviceCredential,
            ...(sourceToken ? { authorization: sourceToken } : {}),
          },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body = responseSchema.parse(await response.json());
        return {
          source,
          status: body.status,
          asOf: new Date(body.asOf),
          metrics: body.metrics,
        } satisfies SourceSnapshot;
      } catch (error) {
        this.logger.warn({ source, err: error }, 'Dashboard source unavailable or returned an invalid contract response');
        return { source, status: 'UNAVAILABLE', metrics: [] } satisfies SourceSnapshot;
      }
    }));
  }

  async check(): Promise<void> {
    const checks = await Promise.all((Object.entries(this.urls) as Array<[SourceName, string]>).map(async ([source, baseUrl]) => {
      const response = await this.fetchImpl(new URL('/health/ready', baseUrl), {
        headers: { 'x-service-credential': this.serviceCredential, accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) throw new Error(`${source} readiness check failed with status ${response.status}`);
    }));
    void checks;
  }
}
