import { Router } from 'express';
import { z } from 'zod';
import { LocationService } from '../../application/locations/location-service.js';
import { requireAuthorization, type AuthorizationPort } from '../../application/auth/authorization.js';

const idSchema = z.string().uuid();
const bodySchema = z.object({ name: z.string().trim().min(1).max(160), type: z.enum(['SITE', 'SHOP', 'WAREHOUSE', 'STORAGE_ZONE']), parentId: z.string().uuid().nullable().optional() }).strict();
const patchSchema = bodySchema.partial().refine((value) => Object.keys(value).length > 0, 'At least one field is required');
const statusSchema = z.object({ active: z.boolean() }).strict();

export function locationRoutes(service: LocationService, auth: AuthorizationPort) {
  const router = Router();
  router.post('/', requireAuthorization(auth, 'location.create'), async (req, res, next) => { try { const body = bodySchema.parse(req.body); res.status(201).json(await service.register(body)); } catch (e) { next(e); } });
  router.get('/', requireAuthorization(auth, 'location.read'), async (_req, res, next) => { try { res.json({ items: await service.list() }); } catch (e) { next(e); } });
  router.get('/:id', requireAuthorization(auth, 'location.read'), async (req, res, next) => { try { const id = idSchema.parse(req.params.id); const value = await service.get(id); value ? res.json(value) : res.status(404).json({ error: { code: 'LOCATION_NOT_FOUND', message: 'Location not found' } }); } catch (e) { next(e); } });
  router.patch('/:id', requireAuthorization(auth, 'location.update'), async (req, res, next) => { try { const id = idSchema.parse(req.params.id); const patch = patchSchema.parse(req.body); const value = await service.update(id, patch); value ? res.json(value) : res.status(404).json({ error: { code: 'LOCATION_NOT_FOUND', message: 'Location not found' } }); } catch (e) { next(e); } });
  router.patch('/:id/status', requireAuthorization(auth, 'location.status'), async (req, res, next) => { try { const id = idSchema.parse(req.params.id); const { active } = statusSchema.parse(req.body); const value = await service.setActive(id, active); value ? res.json(value) : res.status(404).json({ error: { code: 'LOCATION_NOT_FOUND', message: 'Location not found' } }); } catch (e) { next(e); } });
  return router;
}
