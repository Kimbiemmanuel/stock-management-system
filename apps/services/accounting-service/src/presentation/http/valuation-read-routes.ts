import { Router } from 'express';
import { z } from 'zod';
import { GetProductValuation } from '../../application/get-product-valuation.js';

const identifier = z.string().trim().min(1).max(128);

export function valuationReadRoutes(useCase: GetProductValuation): Router {
  const router = Router();
  router.get('/sites/:siteId/products/:productId/valuation', async (request, response, next) => {
    try {
      const siteId = identifier.parse(request.params.siteId);
      const productId = identifier.parse(request.params.productId);
      const valuation = await useCase.execute(request, siteId, productId);
      if (!valuation) return response.status(404).json({ error: { code: 'VALUATION_NOT_INITIALIZED', message: 'No opening stock snapshot has been ingested for this product and site' } });
      return response.status(200).json(valuation);
    } catch (error) { next(error); }
  });
  return router;
}
