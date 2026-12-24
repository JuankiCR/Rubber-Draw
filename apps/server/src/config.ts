import { ValidationError } from '@rubber-draw/domain';

export type BackendProvider = 'local' | 'appwrite';

export interface ServerConfig {
  port: number;
  host: string;
  nodeEnv: string;
  appName: string;
  backendProvider: BackendProvider;
  localDataDir: string;
  appOrigin: string;
  allowedOrigins: string[];
  cookieSecure: boolean | 'auto';
  allowSelfSignup: boolean;
  appwriteAutoSetup: boolean;
  bootstrapAdminEmail?: string;
  bootstrapAdminPassword?: string;
  staticWebDir?: string;
  collabFlushDebounceMs: number;
  integrationSharedSecret?: string;
  embedAllowedOrigins: string[];
}

function parseCookieSecure(raw: string | undefined, nodeEnv: string): boolean | 'auto' {
  if (!raw || raw.trim() === '') {
    return nodeEnv === 'production' ? 'auto' : false;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'auto') return 'auto';
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  throw new ValidationError(`Invalid COOKIE_SECURE value: ${raw}`, 'INVALID_CONFIG');
}

function parseBoolean(raw: string | undefined, fallback: boolean): boolean {
  if (!raw || raw.trim() === '') return fallback;
  const normalized = raw.trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

export function loadServerConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): ServerConfig {
  const nodeEnv = env.NODE_ENV?.trim() || 'development';
  const rawPort = env.PORT?.trim();
  const port = rawPort ? Number(rawPort) : 3000;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ValidationError(`Invalid PORT value: ${rawPort}`, 'INVALID_CONFIG');
  }

  const rawProvider = (env.BACKEND_PROVIDER?.trim() || 'local').toLowerCase();
  if (rawProvider !== 'local' && rawProvider !== 'appwrite') {
    throw new ValidationError(
      `Unsupported BACKEND_PROVIDER '${rawProvider}'. Expected 'local' or 'appwrite'.`,
      'INVALID_CONFIG',
    );
  }

  const rawDebounce = env.COLLAB_FLUSH_DEBOUNCE_MS?.trim();
  const collabFlushDebounceMs = rawDebounce ? Number(rawDebounce) : 2000;

  const rawOrigin = env.APP_ORIGIN?.trim() || 'http://localhost:5173';
  const allowedOrigins = rawOrigin
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0);

  const rawEmbedOrigins = env.EMBED_ALLOWED_ORIGINS?.trim() || '';
  const embedAllowedOrigins = rawEmbedOrigins
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0);

  return {
    port,
    host: env.HOST?.trim() || '0.0.0.0',
    nodeEnv,
    appName: env.APP_NAME?.trim() || 'Rubber Draw',
    backendProvider: rawProvider,
    localDataDir: env.LOCAL_DATA_DIR?.trim() || '.rubber-draw-data',
    appOrigin: allowedOrigins[0] ?? 'http://localhost:5173',
    allowedOrigins: allowedOrigins.length > 0 ? allowedOrigins : ['http://localhost:5173'],
    cookieSecure: parseCookieSecure(env.COOKIE_SECURE, nodeEnv),
    allowSelfSignup: parseBoolean(env.ALLOW_SELF_SIGNUP, false),
    appwriteAutoSetup: parseBoolean(env.APPWRITE_AUTO_SETUP, false),
    bootstrapAdminEmail: env.BOOTSTRAP_ADMIN_EMAIL?.trim() || undefined,
    bootstrapAdminPassword: env.BOOTSTRAP_ADMIN_PASSWORD || undefined,
    staticWebDir: env.STATIC_WEB_DIR?.trim() || undefined,
    collabFlushDebounceMs:
      Number.isFinite(collabFlushDebounceMs) && collabFlushDebounceMs >= 50
        ? collabFlushDebounceMs
        : 2000,
    integrationSharedSecret: env.INTEGRATION_SHARED_SECRET?.trim() || undefined,
    embedAllowedOrigins,
  };
}
