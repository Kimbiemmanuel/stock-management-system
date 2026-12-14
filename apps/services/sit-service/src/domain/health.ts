export type HealthState = 'ok' | 'unavailable';
export interface HealthReport { status: HealthState; checks: { database: HealthState } }
