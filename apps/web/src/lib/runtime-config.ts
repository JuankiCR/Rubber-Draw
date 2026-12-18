export interface RuntimeConfig {
  appName: string;
}

declare global {
  interface Window {
    __RUBBER_DRAW_CONFIG__?: Partial<RuntimeConfig>;
  }
}

const DEFAULT_APP_NAME = 'Rubber Draw';

let cachedConfig: RuntimeConfig | null = null;

function readInjectedAppName(): string | null {
  if (typeof window === 'undefined') return null;
  const injected = window.__RUBBER_DRAW_CONFIG__?.appName?.trim();
  return injected && injected.length > 0 ? injected : null;
}

export function getAppName(): string {
  if (cachedConfig?.appName) return cachedConfig.appName;
  return readInjectedAppName() ?? DEFAULT_APP_NAME;
}

export async function loadRuntimeConfig(): Promise<RuntimeConfig> {
  if (cachedConfig) return cachedConfig;

  const injected = readInjectedAppName();
  if (injected) {
    cachedConfig = { appName: injected };
    return cachedConfig;
  }

  try {
    const res = await fetch('/api/config', { credentials: 'include' });
    if (res.ok) {
      const data = (await res.json()) as Partial<RuntimeConfig>;
      const name = data.appName?.trim();
      cachedConfig = { appName: name && name.length > 0 ? name : DEFAULT_APP_NAME };
      return cachedConfig;
    }
  } catch {
    // Fallback silently to default app name
  }

  cachedConfig = { appName: DEFAULT_APP_NAME };
  return cachedConfig;
}
