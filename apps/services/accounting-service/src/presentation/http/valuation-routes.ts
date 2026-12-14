import { Router } from 'express';
import { z } from 'zod';
import { PreviewValuationUseCase } from '../../application/preview-valuation.js';

const decimalString = z.string().regex(/^-?\d+(\.\d+)?$/, 'Expected a decimal string');
const previewSchema = z.object({
  currentPosition: z.object({
    quantity: decimalString,
    inventoryValue: decimalString,
  }).strict(),
  movement: z.object({
    kind: z.enum(['RECEIPT', 'ISSUE', 'TRANSFER_IN', 'TRANSFER_OUT']),
    quantity: decimalString,
    unitCost: decimalString.optional(),
  }).strict(),
}).strict().superRefine((input, context) => {
  if (['RECEIPT', 'TRANSFER_IN'].includes(input.movement.kind) && input.movement.unitCost === undefined) {
    context.addIssue({ code: 'custom', path: ['movement', 'unitCost'], message: 'Incoming movements require unitCost' });
  }
});

export function valuationRoutes(preview: PreviewValuationUseCase): Router {
  const router = Router();
  router.post('/preview', (request, response, next) => {
    try {
      const input = previewSchema.parse(request.body);
      response.status(200).json(preview.execute(input));
    } catch (error) { next(error); }
  });
  return router;
}
