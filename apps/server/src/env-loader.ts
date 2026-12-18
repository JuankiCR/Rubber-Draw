import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/**
 * Walks upward from `startDir` to find the nearest `.env` file (e.g. monorepo root
 * when invoked via `npm run --workspace=...`) and loads it with Node's built-in
 * `process.loadEnvFile`, which preserves already-set environment variables.
 */
export function loadNearestEnvFile(startDir: string = process.cwd()): string | null {
  let current = resolve(startDir);
  while (true) {
    const candidate = join(current, '.env');
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      return candidate;
    }
    const parent = dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}
