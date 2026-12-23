import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './db.js';

export function migrationsDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    process.env.MIGRATIONS_DIR,
    resolve(process.cwd(), 'db/migrations'),
    resolve(process.cwd(), '../../db/migrations'),
    resolve(here, '../../../db/migrations'),
    resolve(here, '../../../../db/migrations'),
  ].filter(Boolean) as string[];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`Could not locate db/migrations. Looked in: ${candidates.join(', ')}`);
}

export async function migrate(db: Db, opts: { silent?: boolean } = {}): Promise<string[]> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  const dir = migrationsDir();
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const appliedRows = await db.query<{ version: string }>('SELECT version FROM schema_migrations');
  const applied = new Set(appliedRows.rows.map((r) => r.version));
  const newlyApplied: string[] = [];

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(resolve(dir, file), 'utf8');
    try {
      await db.exec(`BEGIN;\n${sql}\nINSERT INTO schema_migrations(version) VALUES ('${file.replace(/'/g, "''")}');\nCOMMIT;`);
      newlyApplied.push(file);
      if (!opts.silent) console.log(`[migrate] applied ${file}`);
    } catch (err) {
      try {
        await db.exec('ROLLBACK;');
      } catch {
        /* transaction may already be aborted/closed */
      }
      throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
    }
  }
  return newlyApplied;
}
