import { Router } from 'express';
import { z } from 'zod';
import type { DashboardAuthorizationPort } from '../../application/authorization.js';
import { GetDashboardUseCase } from '../../application/get-dashboard.js';

const querySchema = z.object({
  from: z.string().datetime({ offset: true }).transform((value) => new Date(value)),
  to: z.string().datetime({ offset: true }).transform((value) => new Date(value)),
  siteIds: z.string().optional().transform((value) => value?.split(',').map((siteId) => siteId.trim()).filter(Boolean)),
}).strict().refine((query) => query.from <= query.to, {
  message: 'from must be earlier than or equal to to',
  path: ['from'],
}).refine((query) => !query.siteIds || query.siteIds.length <= 100, {
  message: 'at most 100 site IDs may be requested',
  path: ['siteIds'],
});

export function dashboardRoutes(useCase: GetDashboardUseCase, authorization: DashboardAuthorizationPort): Router {
  const router = Router();
  router.get('/', async (request, response, next) => {
    try {
      const caller = await authorization.authorize(request);
      if (!caller) throw new Error('Dashboard access denied');
      const query = querySchema.parse(request.query);
      const dashboard = await useCase.execute({
        allowedSiteIds: caller.siteIds,
        requestedSiteIds: query.siteIds,
        period: { from: query.from, to: query.to },
        sourceToken: caller.sourceToken,
      });
      response.status(200).json(dashboard);
    } catch (error) { next(error); }
  });
  return router;
}
