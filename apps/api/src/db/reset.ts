import { existsSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import dotenv from 'dotenv';
import { loadConfig } from '../config.js';

dotenv.config({ path: [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')], quiet: true });

const config = loadConfig(process.env);
if (config.isProduction) {
  console.error('[reset] Refusing to reset a production environment.');
  process.exit(1);
}
if (config.databaseUrl) {
  console.error('[reset] DATABASE_URL is set. Reset managed databases with your provider tooling, not this script.');
  process.exit(1);
}
const pgDir = resolve(config.dataDir, 'pgdata');
if (existsSync(pgDir)) {
  rmSync(pgDir, { recursive: true, force: true });
  console.log(`[reset] Removed local PGlite data at ${pgDir}`);
} else {
  console.log('[reset] No local PGlite data to remove.');
}
