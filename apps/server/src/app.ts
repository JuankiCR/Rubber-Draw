import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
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

  const roomManager = new CollabRoomManager(adapter, {
    flushDebounceMs: config.collabFlushDebounceMs,
  });

  app.addHook('onClose', async () => {
    await roomManager.flushAll();
  });

  registerAuthRoutes(app, adapter, config);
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
    await app.register(fastifyStatic, {
      root,
      prefix: '/',
      wildcard: false,
    });

    app.setNotFoundHandler((req, reply) => {
      if (
        req.method === 'GET' &&
        !req.url.startsWith('/api/') &&
        !req.url.startsWith('/ws/')
      ) {
        return reply.sendFile('index.html');
      }
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: 'Route not found' },
      });
    });
  }

  return { app, roomManager };
}
