import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3050),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().url().startsWith('postgresql://').optional(),
  RABBITMQ_URL: z.string().url().startsWith('amqp://').or(z.string().url().startsWith('amqps://')).optional(),
  ACCOUNTING_EVENTS_EXCHANGE: z.string().min(1).default('business.events.v1'),
  ACCOUNTING_EVENTS_QUEUE: z.string().min(1).default('acc.accounting-facts.v1'),
  ACCOUNTING_RETRY_EXCHANGE: z.string().min(1).default('business.events.retry.v1'),
  ACCOUNTING_DEAD_LETTER_EXCHANGE: z.string().min(1).default('business.events.dead.v1'),
  ACCOUNTING_MAX_RETRIES: z.coerce.number().int().min(0).max(20).default(5),
  ACCOUNTING_RETRY_DELAY_MS: z.coerce.number().int().min(100).max(300_000).default(3_000),
  IAM_AUTHORIZATION_URL: z.string().url().optional(),
  IAM_SERVICE_CREDENTIAL: z.string().min(1).optional(),
  CURRENCY_SCALES_JSON: z.string().optional(),
  CURRENCY_ROUNDING_MODE: z.enum(['HALF_UP', 'HALF_EVEN', 'DOWN']).optional(),
});

export type Environment = z.infer<typeof envSchema>;

export function loadEnvironment(source: NodeJS.ProcessEnv = process.env): Environment {
  const parsed = envSchema.parse(source);
  if (parsed.NODE_ENV === 'production') {
    if (!parsed.DATABASE_URL || !parsed.RABBITMQ_URL || !parsed.IAM_AUTHORIZATION_URL || !parsed.IAM_SERVICE_CREDENTIAL || !parsed.CURRENCY_SCALES_JSON || !parsed.CURRENCY_ROUNDING_MODE) {
      throw new Error('Production ACC requires DATABASE_URL, RABBITMQ_URL, IAM configuration, and approved currency scale/rounding policy');
    }
    if (!parsed.RABBITMQ_URL.startsWith('amqps://') || !parsed.DATABASE_URL.includes('sslmode=require') && !parsed.DATABASE_URL.includes('sslmode=verify-full')) {
      throw new Error('Production ACC requires AMQPS and PostgreSQL sslmode=require or verify-full');
    }
    if (!parsed.IAM_AUTHORIZATION_URL.startsWith('https://')) throw new Error('Production IAM endpoint must use HTTPS');
  }
  return parsed;
}
