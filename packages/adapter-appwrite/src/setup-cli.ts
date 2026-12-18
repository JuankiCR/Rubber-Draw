import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { loadAppwriteConfigFromEnv } from './config.js';
import { setupAppwriteSchema } from './schema.js';

function loadNearestEnvFile(startDir: string = process.cwd()): string | null {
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

async function main(): Promise<void> {
  const loadedEnvPath = loadNearestEnvFile();
  if (loadedEnvPath) {
    console.log(`Loaded environment from ${loadedEnvPath}`);
  }
  const config = loadAppwriteConfigFromEnv();
  console.log(`Provisioning Appwrite 2.0 schema on ${config.endpoint} (project: ${config.projectId})...`);
  await setupAppwriteSchema(config);
  console.log('Appwrite 2.0 schema setup complete.');
}

main().catch((err) => {
  console.error('Failed to provision Appwrite schema:', err);
  process.exit(1);
});
