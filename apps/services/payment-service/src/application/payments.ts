import { z } from 'zod';

const id = z.string().trim().min(1).max(128);
const amount = z.string().regex(/^(0|[1-9]\d*)(\.\d+)?$/).max(60).refine(value => /[1-9]/.test(value), 'Amount must be positive');
export const paymentInput = z.object({
  operationId: id, invoiceId: id, customerId: id, amount,
  currency: z.string().regex(/^[A-Z]{3}$/), method: id, reference: id,
  receivedAt: z.string().datetime({ offset: true }),
}).strict();
export type PaymentInput = z.infer<typeof paymentInput>;
export interface PaymentResult { paymentId: string; invoiceId: string; paid: string; remaining: string; status: 'PARTIALLY_PAID' | 'PAID' }
export interface PaymentRepository {
  // Must check the invoice obligation and currency, lock its allocation, deduplicate the operation,
  // and persist the payment and resulting balance atomically. Overpayment policy is not yet approved.
  apply(input: PaymentInput): Promise<PaymentResult>;
}
export class RecordPayment {
  constructor(private readonly repository: PaymentRepository) {}
  execute(input: unknown): Promise<PaymentResult> { return this.repository.apply(paymentInput.parse(input)); }
}
