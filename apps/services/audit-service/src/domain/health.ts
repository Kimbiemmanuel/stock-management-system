export type HealthReport = {
  status: 'ok' | 'unavailable';
  checks: { database: 'ok' | 'unavailable'; iam: 'ok' | 'unavailable'; eventBroker: 'ok' | 'unavailable' };
};
