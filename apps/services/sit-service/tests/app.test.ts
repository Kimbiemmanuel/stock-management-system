import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import pino from 'pino';
import { createApp } from '../src/presentation/http/app.js';

describe('SIT service foundation', () => {
  it('identifies the service at the browser root URL', async () => {
    const response = await request(createApp(pino({ enabled: false }), { check: async () => {} })).get('/');
    expect(response.status).toBe(200);
    expect(response.body.service).toBe('SIT — Sites and Transfers');
    expect(response.body.health.ready).toBe('/health/ready');
  });
  it('reports liveness without depending on the database', async () => {
    const check = vi.fn(async () => { throw new Error('database unavailable'); });
    const response = await request(createApp(pino({ enabled: false }), { check })).get('/health/live');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
    expect(check).not.toHaveBeenCalled();
  });
  it('reports readiness when the database check succeeds', async () => {
    const response = await request(createApp(pino({ enabled: false }), { check: async () => {} })).get('/health/ready');
    expect(response.status).toBe(200);
    expect(response.body.checks.database).toBe('ok');
  });
  it('returns a safe unavailable error when the database check fails', async () => {
    const response = await request(createApp(pino({ enabled: false }), { check: async () => { throw new Error('secret'); } })).get('/health/ready');
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(response.text).not.toContain('secret');
  });
});
