import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const sql = await readFile(new URL('../migrations/0001_stock.sql', import.meta.url), 'utf8');
const checksum = createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('stock:schema',0))");
    await client.query('CREATE TABLE IF NOT EXISTS stock_schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
    const existing = await client.query("SELECT checksum FROM stock_schema_migrations WHERE name='0001_stock'");
    if (existing.rows[0]) {
      if (existing.rows[0].checksum !== checksum) throw new Error('Applied migration has changed');
      console.log('Stock migration already applied.');
    } else {
      await client.query(sql);
      await client.query("INSERT INTO stock_schema_migrations(name,checksum) VALUES('0001_stock',$1)", [checksum]);
      console.log('Applied stock migration.');
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
} finally { await pool.end(); }
