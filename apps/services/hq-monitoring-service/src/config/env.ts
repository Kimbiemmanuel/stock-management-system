import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3060),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  IAM_AUTHORIZATION_URL: z.string().url().optional(),
  IAM_SERVICE_CREDENTIAL: z.string().min(1).optional(),
  STK_BASE_URL: z.string().url().optional(),
  INV_BASE_URL: z.string().url().optional(),
  SIT_BASE_URL: z.string().url().optional(),
  CMD_BASE_URL: z.string().url().optional(),
  SOURCE_SERVICE_CREDENTIAL: z.string().min(1).optional(),
  INTEGRATION_TIMEOUT_MS: z.coerce.number().int().min(100).max(30_000).default(3_000),
});

export type Environment = z.infer<typeof envSchema>;

export function loadEnvironment(source: NodeJS.ProcessEnv = process.env): Environment {
  const parsed = envSchema.parse(source);
  if (parsed.NODE_ENV === 'production') {
    const required = ['IAM_AUTHORIZATION_URL', 'IAM_SERVICE_CREDENTIAL', 'STK_BASE_URL', 'INV_BASE_URL', 'SIT_BASE_URL', 'CMD_BASE_URL', 'SOURCE_SERVICE_CREDENTIAL'] as const;
    const missing = required.filter((name) => !parsed[name]);
    if (missing.length > 0) throw new Error(`Missing required production integration configuration: ${missing.join(', ')}`);
    const endpoints = [parsed.IAM_AUTHORIZATION_URL, parsed.STK_BASE_URL, parsed.INV_BASE_URL, parsed.SIT_BASE_URL, parsed.CMD_BASE_URL];
    if (endpoints.some((endpoint) => endpoint && new URL(endpoint).protocol !== 'https:')) {
      throw new Error('Production IAM and source endpoints must use HTTPS');
    }
  }
  return parsed;
}
