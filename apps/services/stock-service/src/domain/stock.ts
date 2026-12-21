import { z } from 'zod';

const identifier = z.string().trim().min(1).max(128);
const decimal = z.string().regex(/^(0|[1-9]\d*)(\.\d+)?$/).max(60);
export const movementKinds = ['RECEIPT', 'ISSUE', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT'] as const;
export const movementInputSchema = z.object({
  operationId: identifier,
  movementType: z.enum(movementKinds),
  siteId: z.string().trim().min(1).max(64),
  productId: identifier,
  quantity: decimal,
  unitCost: decimal.optional(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  businessReference: z.object({
    type: z.enum(['INVOICE', 'TRANSFER', 'INTERNAL_ORDER', 'ADJUSTMENT']),
    id: identifier,
    lineId: identifier.optional(),
  }).strict().optional(),
}).strict().superRefine((input, ctx) => {
  if (!/[1-9]/.test(input.quantity)) ctx.addIssue({ code: 'custom', path: ['quantity'], message: 'Quantity must be positive' });
  if (isIncoming(input.movementType) && input.unitCost === undefined)
    ctx.addIssue({ code: 'custom', path: ['unitCost'], message: 'Incoming movements require unit cost' });
  if (!isIncoming(input.movementType) && input.unitCost !== undefined)
    ctx.addIssue({ code: 'custom', path: ['unitCost'], message: 'Outgoing cost is calculated from the stock position' });
  if (input.movementType.startsWith('TRANSFER_') && input.businessReference?.type !== 'TRANSFER')
    ctx.addIssue({ code: 'custom', path: ['businessReference'], message: 'Transfer movements require a transfer reference' });
});

export type MovementInput = z.infer<typeof movementInputSchema>;
export type MovementKind = typeof movementKinds[number];
export function isIncoming(kind: MovementKind): boolean {
  return kind === 'RECEIPT' || kind === 'TRANSFER_IN' || kind === 'ADJUSTMENT_IN';
}
export interface StockPosition {
  siteId: string;
  productId: string;
  currency: string;
  quantity: string;
  inventoryValue: string;
  aggregateVersion: string;
}
export interface RecordedMovement {
  schemaVersion: '1.0.0';
  movementId: string;
  eventId: string;
  aggregateVersion: string;
  occurredAt: string;
  movementType: MovementKind;
  siteId: string;
  productId: string;
  quantity: string;
  unitCost?: string;
  currency: string;
  businessReference?: MovementInput['businessReference'];
}
export class StockConflict extends Error {}
export class InsufficientStock extends StockConflict {}
