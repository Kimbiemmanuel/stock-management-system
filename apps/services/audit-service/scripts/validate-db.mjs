import { Pool } from 'pg';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, application_name: 'audit-schema-check', max: 1 });
try {
  const result = await pool.query(`SELECT
    to_regclass('public."AuditEvent"') IS NOT NULL AS has_events,
    to_regclass('public."AuditChainHead"') IS NOT NULL AS has_chain_head,
    EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='AuditEvent_append_only' AND NOT tgisinternal) AS has_append_only_trigger`);
  const schema = result.rows[0];
  if (!schema?.has_events || !schema.has_chain_head || !schema.has_append_only_trigger) {
    throw new Error('AUD schema is incomplete; run npm run db:deploy');
  }
  console.log('AUD PostgreSQL schema, chain head and append-only trigger are present.');
} finally { await pool.end(); }
