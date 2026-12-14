import { describe, expect, it } from 'vitest';
import { buildDashboard, sumDecimalStrings, type DashboardPeriod, type SourceSnapshot } from '../src/domain/dashboard.js';

const period: DashboardPeriod = { from: new Date('2026-12-01T00:00:00.000Z'), to: new Date('2026-12-14T23:59:59.000Z') };

function sources(overrides: Partial<Record<'STK' | 'INV' | 'SIT' | 'CMD', SourceSnapshot>> = {}): SourceSnapshot[] {
  return [
    { source: 'STK', status: 'CURRENT', asOf: new Date('2026-12-14T10:00:00Z'), metrics: [
      { siteId: 'site-1', code: 'stock_units', definitionVersion: '1', label: 'Stock units', value: '10', unit: 'units', aggregation: 'SUM' },
      { siteId: 'site-2', code: 'stock_units', definitionVersion: '1', label: 'Stock units', value: '5', unit: 'units', aggregation: 'SUM' },
    ] },
    { source: 'INV', status: 'CURRENT', asOf: new Date('2026-12-14T10:00:00Z'), metrics: [
      { siteId: 'site-1', code: 'sales', definitionVersion: '1', label: 'Sales', value: '100.25', unit: 'currency', currency: 'NGN', aggregation: 'SUM' },
      { siteId: 'site-2', code: 'sales', definitionVersion: '1', label: 'Sales', value: '20.5', unit: 'currency', currency: 'NGN', aggregation: 'SUM' },
    ] },
    { source: 'SIT', status: 'CURRENT', asOf: new Date('2026-12-14T10:00:00Z'), metrics: [] },
    { source: 'CMD', status: 'CURRENT', asOf: new Date('2026-12-14T10:00:00Z'), metrics: [] },
    ...Object.values(overrides).filter((value): value is SourceSnapshot => value !== undefined),
  ];
}

describe('HOD dashboard aggregation', () => {
  it('adds exact decimal totals only when site metric definitions match and are current', () => {
    const result = buildDashboard({ siteIds: ['site-1', 'site-2'], period, snapshots: sources(), generatedAt: new Date('2026-12-14T11:00:00Z') });
    expect(result.completeness).toBe('COMPLETE');
    expect(result.metrics.find((metric) => metric.code === 'sales')?.total).toBe('120.75');
    expect(result.sources).toHaveLength(4);
  });

  it('keeps visible source values but labels stale snapshots and suppresses totals', () => {
    const snapshots = sources();
    const stock = snapshots.find((snapshot) => snapshot.source === 'STK')!;
    stock.status = 'STALE';
    const result = buildDashboard({ siteIds: ['site-1', 'site-2'], period, snapshots, generatedAt: new Date() });
    const stockMetric = result.metrics.find((metric) => metric.code === 'stock_units');
    expect(stockMetric?.total).toBeNull();
    expect(stockMetric?.reason).toBe('STALE_SOURCE');
    expect(result.completeness).toBe('INCOMPLETE');
  });

  it('keeps partial source values visible but suppresses totals and marks dashboard incomplete', () => {
    const snapshots = sources();
    snapshots.find((snapshot) => snapshot.source === 'STK')!.status = 'PARTIAL';
    const result = buildDashboard({ siteIds: ['site-1', 'site-2'], period, snapshots, generatedAt: new Date() });
    const stockMetric = result.metrics.find((metric) => metric.code === 'stock_units');
    expect(stockMetric?.total).toBeNull();
    expect(stockMetric?.reason).toBe('PARTIAL_SOURCE');
    expect(result.completeness).toBe('INCOMPLETE');
  });

  it('does not compare or total a measure missing from an authorized site', () => {
    const snapshots = sources();
    snapshots.find((snapshot) => snapshot.source === 'STK')!.metrics.pop();
    const result = buildDashboard({ siteIds: ['site-1', 'site-2'], period, snapshots, generatedAt: new Date() });
    const metric = result.metrics.find((entry) => entry.code === 'stock_units');
    expect(metric?.total).toBeNull();
    expect(metric?.reason).toBe('MISSING_SITE_VALUE');
  });

  it('does not combine values with inconsistent currency or definition', () => {
    const snapshots = sources();
    snapshots.find((snapshot) => snapshot.source === 'INV')!.metrics[1]!.currency = 'USD';
    const result = buildDashboard({ siteIds: ['site-1', 'site-2'], period, snapshots, generatedAt: new Date() });
    const sales = result.metrics.find((metric) => metric.code === 'sales');
    expect(sales?.total).toBeNull();
    expect(sales?.reason).toBe('INCONSISTENT_DEFINITION');
  });

  it('sums decimal strings without floating-point rounding', () => {
    expect(sumDecimalStrings(['0.1', '0.2', '1.003'])).toBe('1.303');
    expect(sumDecimalStrings(['not-a-number', '1'])).toBeNull();
  });
});
