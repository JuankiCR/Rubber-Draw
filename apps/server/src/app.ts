import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import type { BackendAdapter } from '@rubber-draw/domain';
import { CollabRoomManager } from './collab/room-manager.js';
import type { ServerConfig } from './config.js';
import { registerErrorHandler } from './error-handler.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerBlobRoutes } from './routes/blobs.js';
import { registerCollabRoutes } from './routes/collab.js';
import { registerDiagramRoutes } from './routes/diagrams.js';
import { registerIntegrationRoutes } from './routes/integration.js';
import { registerLibraryRoutes } from './routes/libraries.js';
import { registerProjectRoutes } from './routes/projects.js';
import { registerPublicRoutes } from './routes/public.js';
import { registerWorkspaceRoutes } from './routes/workspaces.js';

export interface CreateAppOptions {
  adapter: BackendAdapter;
  config: ServerConfig;
  logger?: boolean;
}

export interface CreatedApp {
  app: FastifyInstance;
  roomManager: CollabRoomManager;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderRuntimeIndexHtml(rawHtml: string, appName: string): string {
  const escaped = escapeHtmlAttr(appName);
  const metaKeys = [
    'application-name',
    'apple-mobile-web-app-title',
    'og:site_name',
    'og:title',
    'twitter:title',
  ];

  let html = rawHtml.replace(/<title>[^<]*<\/title>/i, () => `<title>${escaped}</title>`);

  for (const key of metaKeys) {
    const pattern = new RegExp(
      `(<meta\\b[^>]*\\b(?:name|property)=["']${key}["'][^>]*\\bcontent=)(["'])[^"']*\\2`,
      'i',
    );
    html = html.replace(pattern, (_, prefix: string, quote: string) => `${prefix}${quote}${escaped}${quote}`);
  }

  const runtimeScript = `<script>window.__RUBBER_DRAW_CONFIG__=${JSON.stringify({ appName }).replaceAll('<', '\\u003c')};</script>`;
  if (/<\/head>/i.test(html)) {
    html = html.replace(/<\/head>/i, () => `    ${runtimeScript}\n  </head>`);
  }

  return html;
}

export async function createApp({
  adapter,
  config,
  logger = false,
}: CreateAppOptions): Promise<CreatedApp> {
  const app = Fastify({
    logger,
    trustProxy: true,
    bodyLimit: 20 * 1024 * 1024,
  });

  await app.register(cookie);
  await app.register(cors, {
    origin:
      config.allowedOrigins.length === 1
        ? config.allowedOrigins[0]
        : config.allowedOrigins,
    credentials: true,
  });
  await app.register(websocket);

  registerErrorHandler(app);

  // Behind HTTP/2 proxies (e.g. Traefik), bodyless POST/DELETE requests without Content-Type
  // can arrive chunked; Fastify rejects those with 415 unless a wildcard parser allows empty bodies.
  app.addContentTypeParser('*', { parseAs: 'string' }, (req, body, done) => {
    const contentType = req.headers['content-type'];
    const raw = typeof body === 'string' ? body : '';
    if (!contentType && raw.trim() === '') {
      done(null, undefined);
      return;
    }
    const err = Object.assign(
      new Error(`Unsupported Media Type${contentType ? `: ${contentType}` : ''}`),
      { statusCode: 415 },
    );
    done(err);
  });

  const roomManager = new CollabRoomManager(adapter, {
    flushDebounceMs: config.collabFlushDebounceMs,
  });

  if (config.embedAllowedOrigins.length > 0) {
    const frameAncestors = `frame-ancestors 'self' ${config.embedAllowedOrigins.join(' ')}`;
    app.addHook('onSend', async (_req, reply, payload) => {
      const contentType = reply.getHeader('content-type');
      if (typeof contentType === 'string' && contentType.includes('text/html')) {
        reply.header('Content-Security-Policy', frameAncestors);
      }
      return payload;
    });
  }

  app.addHook('onClose', async () => {
    await roomManager.flushAll();
  });

  registerAuthRoutes(app, adapter, config);
  if (config.integrationSharedSecret) {
    registerIntegrationRoutes(app, adapter, config);
  }
  registerAdminRoutes(app, adapter);
  registerWorkspaceRoutes(app, adapter);
  registerProjectRoutes(app, adapter);
  registerDiagramRoutes(app, adapter, roomManager);
  registerPublicRoutes(app, adapter, roomManager);
  registerLibraryRoutes(app, adapter);
  registerBlobRoutes(app, adapter);
  registerCollabRoutes(app, adapter, roomManager);

  if (config.staticWebDir && existsSync(config.staticWebDir)) {
    const root = resolve(config.staticWebDir);
    const indexPath = join(root, 'index.html');
    const renderedIndexHtml = existsSync(indexPath)
      ? renderRuntimeIndexHtml(readFileSync(indexPath, 'utf8'), config.appName)
      : null;

    await app.register(fastifyStatic, {
      root,
      prefix: '/',
      wildcard: false,
      index: false,
      globIgnore: ['index.html'],
    });

    if (renderedIndexHtml !== null) {
      const sendIndex = (_req: unknown, reply: { type: (t: string) => { send: (b: string) => unknown } }) =>
        reply.type('text/html; charset=utf-8').send(renderedIndexHtml);
      app.get('/', sendIndex);
      app.get('/index.html', sendIndex);
    }

    app.setNotFoundHandler((req, reply) => {
      if (
        req.method === 'GET' &&
        !req.url.startsWith('/api/') &&
        !req.url.startsWith('/ws/')
      ) {
        if (renderedIndexHtml !== null) {
          return reply.type('text/html; charset=utf-8').send(renderedIndexHtml);
        }
        return reply.sendFile('index.html');
      }
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Route not found' },
      });
    });
  }

  return { app, roomManager };
}
