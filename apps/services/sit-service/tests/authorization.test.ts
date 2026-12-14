import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { requireAuthorization, type AuthorizationPort } from '../src/application/auth/authorization.js';

describe('authorization boundary', () => {
  it('rejects unauthenticated requests', async () => {
    const app = express();
    const auth: AuthorizationPort = { authorize: async () => null };
    app.get('/protected', requireAuthorization(auth, 'location.read'), (_req, res) => res.sendStatus(204));
    expect((await request(app).get('/protected')).status).toBe(401);
  });
  it('rejects callers without an approved permission', async () => {
    const app = express();
    const auth: AuthorizationPort = { authorize: async () => null };
    app.get('/protected', requireAuthorization(auth, 'location.update'), (_req, res) => res.sendStatus(204));
    expect((await request(app).get('/protected').set('Authorization', 'Bearer test-token')).status).toBe(403);
  });
});
