import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3010),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().url().startsWith('postgresql://'),
  STOCK_MANAGEMENT_BASE_URL: z.string().url().optional(),
  STOCK_MANAGEMENT_SERVICE_TOKEN: z.string().min(1).optional(),
  DEMO_AUTH_ENABLED: z.enum(['true', 'false']).default('false'),
  STOCK_ADAPTER: z.enum(['unconfigured', 'mock']).default('unconfigured'),
});

export type Environment = z.infer<typeof envSchema>;

export function loadEnvironment(source: NodeJS.ProcessEnv = process.env): Environment {
  return envSchema.parse(source);
}
