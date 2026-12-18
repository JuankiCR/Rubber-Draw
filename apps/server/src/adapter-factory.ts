import {
  createAppwriteAdapter,
  loadAppwriteConfigFromEnv,
  setupAppwriteSchema,
} from '@rubber-draw/adapter-appwrite';
import { createLocalAdapter } from '@rubber-draw/adapter-local';
import type { BackendAdapter } from '@rubber-draw/domain';
import type { ServerConfig } from './config.js';

/**
 * Optionally provisions the active backend schema idempotently at startup.
 * Keeps `adapter-factory.ts` as the sole file in `apps/server` importing concrete adapters.
 */
export async function maybeAutoProvisionBackend(
  config: ServerConfig,
  env: Record<string, string | undefined> = process.env,
  log: (msg: string) => void = console.log,
): Promise<void> {
  if (config.backendProvider === 'appwrite' && config.appwriteAutoSetup) {
    const awConfig = loadAppwriteConfigFromEnv(env);
    log(`Running idempotent Appwrite 2.0 schema setup on ${awConfig.endpoint}...`);
    await setupAppwriteSchema(awConfig, log);
  }
}

/**
 * Single composition root where concrete BaaS adapters are instantiated.
 * No other file in `apps/server` imports adapter packages directly.
 */
export function createAdapterFromConfig(
  config: ServerConfig,
  env: Record<string, string | undefined> = process.env,
): BackendAdapter {
  switch (config.backendProvider) {
    case 'local':
      return createLocalAdapter(config.localDataDir);
    case 'appwrite':
      return createAppwriteAdapter(loadAppwriteConfigFromEnv(env));
  }
}
