import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type pg from 'pg';
import type { AppConfig } from '../config.js';

export interface QueryResult<T = any> {
  rows: T[];
  rowCount: number;
}

export interface Db {
  readonly dialect: 'pglite' | 'postgres';
  query<T = any>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  exec(sql: string): Promise<void>;
  tx<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function wrapPglite(client: PGlite, dialect: Db['dialect'] = 'pglite', inTx = false): Db {
  return {
    dialect,
    async query<T>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
      const result: any = await client.query(sql, params as any[]);
      return {
        rows: (result.rows ?? []) as T[],
        rowCount: result.affectedRows ?? result.rowCount ?? (result.rows ? result.rows.length : 0),
      };
    },
    async exec(sql: string): Promise<void> {
      await client.exec(sql);
    },
    async tx<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
      if (inTx) return fn(this);
      return client.transaction(async (txClient) => fn(wrapPglite(txClient as unknown as PGlite, dialect, true)));
    },
    async close() {
      if (!inTx) await client.close();
    },
  };
}

function wrapPgPool(pool: pg.Pool): Db {
  return {
    dialect: 'postgres',
    async query<T>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
      const result = await pool.query(sql, params as any[]);
      return { rows: result.rows as T[], rowCount: result.rowCount ?? 0 };
    },
    async exec(sql: string): Promise<void> {
      await pool.query(sql);
    },
    async tx<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      const txDb: Db = {
        dialect: 'postgres',
        async query<U>(sql: string, params: unknown[] = []): Promise<QueryResult<U>> {
          const result = await client.query(sql, params as any[]);
          return { rows: result.rows as U[], rowCount: result.rowCount ?? 0 };
        },
        async exec(sql: string): Promise<void> {
          await client.query(sql);
        },
        tx: async (inner) => inner(txDb),
        close: async () => {},
      };
      try {
        await client.query('BEGIN');
        const value = await fn(txDb);
        await client.query('COMMIT');
        return value;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

export async function createDb(config: AppConfig): Promise<Db> {
  if (config.databaseUrl) {
    // Load the PostgreSQL driver only when a real DATABASE_URL is configured,
    // so embedded-PGlite deployments do not require the `pg` package at runtime.
    const { default: pgDriver } = await import('pg');
    const pool = new pgDriver.Pool({
      connectionString: config.databaseUrl,
      max: Number(process.env.DATABASE_POOL_MAX || 20),
      ssl: process.env.DATABASE_SSL === 'false' ? undefined : process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
    });
    await pool.query('SELECT 1');
    return wrapPgPool(pool);
  }

  const dataDir = resolve(config.dataDir, 'pgdata');
  mkdirSync(dataDir, { recursive: true });
  const client = new PGlite(dataDir);
  await client.waitReady;
  return wrapPglite(client);
}

export async function createMemoryDb(): Promise<Db> {
  const client = new PGlite();
  await client.waitReady;
  return wrapPglite(client);
}

export function toInt(value: unknown, fallback = 0): number {
  if (value === null || value === undefined) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

export function toNum(value: unknown, fallback = 0): number {
  if (value === null || value === undefined) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function parseJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}
