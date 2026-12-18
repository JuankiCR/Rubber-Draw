import { createAdapterFromConfig, maybeAutoProvisionBackend } from './adapter-factory.js';
import { createApp } from './app.js';
import { bootstrapServer } from './bootstrap.js';
import { loadServerConfigFromEnv } from './config.js';
import { loadNearestEnvFile } from './env-loader.js';

async function main(): Promise<void> {
  const loadedEnvPath = loadNearestEnvFile();
  const config = loadServerConfigFromEnv();
  await maybeAutoProvisionBackend(config, process.env, (msg) => console.log('[setup]', msg));
  const adapter = createAdapterFromConfig(config);

  const healthy = await adapter.healthcheck();
  if (!healthy) {
    throw new Error(`Backend provider '${config.backendProvider}' failed healthcheck`);
  }

  const bootstrapAdmin = await bootstrapServer(adapter, config);

  const { app } = await createApp({
    adapter,
    config,
    logger: true,
  });

  app.log.info(
    {
      envFile: loadedEnvPath ?? 'none',
      provider: adapter.providerName,
      allowSelfSignup: config.allowSelfSignup,
      bootstrapAdminEmail: bootstrapAdmin?.email ?? null,
    },
    'Rubber-Draw server configuration initialized',
  );

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Shutting down Rubber-Draw server...');
    await app.close();
    await adapter.close?.();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: config.host, port: config.port });
  app.log.info(
    `Rubber-Draw listening on http://${config.host}:${config.port} (provider: ${adapter.providerName})`,
  );
}

main().catch((err) => {
  console.error('Failed to start Rubber-Draw server:', err);
  process.exit(1);
});
