export const REQUIRED_SOURCES = ['STK', 'INV', 'SIT', 'CMD'] as const;
export type SourceName = typeof REQUIRED_SOURCES[number];
export type SourceFreshness = 'CURRENT' | 'STALE' | 'PARTIAL' | 'UNAVAILABLE';
export type Aggregation = 'SUM' | 'NONE';

export type DashboardPeriod = { from: Date; to: Date };
export type SiteMetric = {
  siteId: string;
  code: string;
  definitionVersion: string;
  label: string;
  value: string;
  unit: string;
  currency?: string;
  aggregation: Aggregation;
};
export type SourceSnapshot = {
  source: SourceName;
  status: SourceFreshness;
  asOf?: Date;
  metrics: SiteMetric[];
};
export type DashboardInput = {
  siteIds: string[];
  period: DashboardPeriod;
  snapshots: SourceSnapshot[];
  generatedAt: Date;
};
export type MetricComparison = {
  source: SourceName;
  code: string;
  definitionVersion: string;
  label: string;
  unit: string;
  currency?: string;
  aggregation: Aggregation;
  sites: Array<{ siteId: string; value: string | null }>;
  total: string | null;
  comparable: boolean;
  reason?: 'SOURCE_UNAVAILABLE' | 'STALE_SOURCE' | 'PARTIAL_SOURCE' | 'MISSING_SITE_VALUE' | 'INCONSISTENT_DEFINITION' | 'INVALID_SOURCE_VALUE' | 'NON_ADDITIVE';
};

export function sumDecimalStrings(values: string[]): string | null {
  const parsed = values.map((value) => /^(-?)(\d+)(?:\.(\d+))?$/.exec(value));
  if (parsed.some((part) => part === null)) return null;
  const scale = Math.max(...parsed.map((part) => part?.[3]?.length ?? 0));
  const factor = 10n ** BigInt(scale);
  const total = parsed.reduce((sum, part) => {
    if (!part) return sum;
    const fraction = part[3] ?? '';
    const integer = BigInt(`${part[2]}${fraction.padEnd(scale, '0')}`);
    return sum + (part[1] === '-' ? -integer : integer);
  }, 0n);
  const sign = total < 0n ? '-' : '';
  const digits = (total < 0n ? -total : total).toString().padStart(scale + 1, '0');
  if (scale === 0) return `${sign}${digits}`;
  const whole = digits.slice(0, -scale) || '0';
  const fraction = digits.slice(-scale).replace(/0+$/, '');
  return `${sign}${whole}${fraction ? `.${fraction}` : ''}`;
}

export function buildDashboard(input: DashboardInput) {
  const bySource = new Map(input.snapshots.map((snapshot) => [snapshot.source, snapshot]));
  const sources = REQUIRED_SOURCES.map((source) => {
    const snapshot = bySource.get(source);
    return {
      source,
      status: snapshot?.status ?? 'UNAVAILABLE',
      asOf: snapshot?.asOf?.toISOString() ?? null,
      missing: snapshot === undefined,
    };
  });
  const allowedSites = new Set(input.siteIds);
  const metricGroups = new Map<string, Array<{ metric: SiteMetric; freshness: SourceFreshness }>>();

  for (const snapshot of input.snapshots) {
    for (const metric of snapshot.metrics) {
      if (!allowedSites.has(metric.siteId)) continue;
      const key = JSON.stringify([snapshot.source, metric.code]);
      const group = metricGroups.get(key) ?? [];
      group.push({ metric, freshness: snapshot.status });
      metricGroups.set(key, group);
    }
  }

  const metrics: MetricComparison[] = [...metricGroups.entries()].map(([key, rows]) => {
    const [source, code] = JSON.parse(key) as [SourceName, string];
    const first = rows[0]!.metric;
    const values = new Map<string, SiteMetric>();
    for (const { metric } of rows) {
      if (values.has(metric.siteId)) continue;
      values.set(metric.siteId, metric);
    }
    const siteValues = input.siteIds.map((siteId) => ({ siteId, value: values.get(siteId)?.value ?? null }));
    const missingSite = siteValues.some((site) => site.value === null);
    const inconsistent = rows.length !== values.size || rows.some(({ metric }) => metric.definitionVersion !== first.definitionVersion
      || metric.label !== first.label || metric.unit !== first.unit
      || metric.currency !== first.currency || metric.aggregation !== first.aggregation);
    const sourceSnapshot = bySource.get(source);
    const unavailable = sourceSnapshot === undefined || sourceSnapshot.status === 'UNAVAILABLE';
    const stale = rows.some(({ freshness }) => freshness === 'STALE') || sourceSnapshot?.status === 'STALE';
    const partial = sourceSnapshot?.status === 'PARTIAL';
    const isComparable = !missingSite && !inconsistent && !stale && !unavailable && !partial;
    const total = isComparable && first.aggregation === 'SUM'
      ? sumDecimalStrings(siteValues.map((site) => site.value!))
      : null;
    const reason = unavailable ? 'SOURCE_UNAVAILABLE'
      : stale ? 'STALE_SOURCE'
      : partial ? 'PARTIAL_SOURCE'
      : inconsistent ? 'INCONSISTENT_DEFINITION'
      : missingSite ? 'MISSING_SITE_VALUE'
      : first.aggregation === 'NONE' ? 'NON_ADDITIVE'
      : total === null ? 'INVALID_SOURCE_VALUE'
      : undefined;
    return {
      source, code, definitionVersion: first.definitionVersion, label: first.label,
      unit: first.unit, ...(first.currency ? { currency: first.currency } : {}),
      aggregation: first.aggregation, sites: siteValues, total,
      comparable: isComparable && (first.aggregation === 'NONE' || total !== null),
      ...(reason ? { reason } : {}),
    };
  });

  const sourcesCurrent = sources.every((source) => source.status === 'CURRENT');
  const allMetricsComparable = metrics.length > 0 && metrics.every((metric) => metric.comparable);
  return {
    period: { from: input.period.from.toISOString(), to: input.period.to.toISOString() },
    generatedAt: input.generatedAt.toISOString(),
    siteIds: [...input.siteIds],
    completeness: sourcesCurrent && allMetricsComparable ? 'COMPLETE' : 'INCOMPLETE',
    sources,
    metrics,
  };
}
