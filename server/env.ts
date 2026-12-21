import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnvFile } from 'node:process';

/**
 * Load a local `.env` for tsx-run entrypoints (API, seed, smoke tests).
 * Existing process environment variables always win, so Heroku config vars
 * and shell exports are never overwritten. Next.js loads `.env` itself.
 */
const envPath = resolve(process.cwd(), '.env');

if (existsSync(envPath)) {
  try {
    loadEnvFile(envPath);
  } catch (err) {
    console.warn(`[env] could not load ${envPath}: ${(err as Error).message}`);
  }
}
