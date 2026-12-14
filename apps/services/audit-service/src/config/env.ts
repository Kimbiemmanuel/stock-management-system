import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3040),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().url().startsWith('postgresql://'),
  IAM_BASE_URL: z.string().url().optional(),
  IAM_SERVICE_CREDENTIAL: z.string().min(1).optional(),
  IAM_TIMEOUT_MS: z.coerce.number().int().min(100).max(10_000).default(2_000),
  RABBITMQ_URL: z.string().url().optional(),
  AUDIT_QUEUE: z.string().min(1).default('audit.audit-events.v1'),
  AUDIT_EXCHANGE: z.string().min(1).default('business.events.v1'),
  AUDIT_RETRY_EXCHANGE: z.string().min(1).default('audit.retry.v1'),
  AUDIT_DEAD_LETTER_EXCHANGE: z.string().min(1).default('audit.dead-letter.v1'),
  AUDIT_MAX_RETRIES: z.coerce.number().int().min(0).max(20).default(5),
  AUDIT_RETRY_DELAY_MS: z.coerce.number().int().min(100).max(300_000).default(5_000),
  AUDIT_RETENTION_DAYS: z.coerce.number().int().positive().optional(),
  AUDIT_CHECKPOINT_URL: z.string().url().optional(),
});

export type Environment = z.infer<typeof envSchema>;

export function loadEnvironment(source: NodeJS.ProcessEnv = process.env): Environment {
  const environment = envSchema.parse(source);
  if (environment.NODE_ENV === 'production') {
    if (!environment.IAM_BASE_URL?.startsWith('https://') || !environment.IAM_SERVICE_CREDENTIAL)
      throw new Error('Production requires HTTPS IAM and an IAM service credential');
    if (!environment.RABBITMQ_URL?.startsWith('amqps://')) throw new Error('Production requires AMQPS event delivery');
    if (!environment.AUDIT_RETENTION_DAYS || !environment.AUDIT_CHECKPOINT_URL?.startsWith('https://'))
      throw new Error('Production requires an approved retention policy and external checkpoint configuration');
    throw new Error('AUD production mode is disabled until retention enforcement and signed external checkpoint operations are implemented and tested');
  }
  return environment;
}
