import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');
const migrationName = '0001_audit_ledger';
const migrationPath = fileURLToPath(new URL('../migrations/0001_audit_ledger.sql', import.meta.url));
const sql = await readFile(migrationPath, 'utf8');
const checksum = createHash('sha256').update(sql).digest('hex');
const pool = new Pool({ connectionString: databaseUrl, application_name: 'audit-migrations', max: 1 });

try {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', ['stock-management:audit:migrations']);
    await client.query(`CREATE TABLE IF NOT EXISTS audit_schema_migrations (
      migration_name text PRIMARY KEY, checksum char(64) NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const existing = await client.query('SELECT checksum FROM audit_schema_migrations WHERE migration_name=$1', [migrationName]);
    if (existing.rows[0]) {
      if (existing.rows[0].checksum.trim() !== checksum) throw new Error(`Applied migration ${migrationName} has been modified`);
      console.log(`Migration ${migrationName} is already applied.`);
    } else {
      await client.query(sql);
      await client.query('INSERT INTO audit_schema_migrations(migration_name,checksum) VALUES($1,$2)', [migrationName, checksum]);
      console.log(`Applied migration ${migrationName}.`);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
} finally { await pool.end(); }
