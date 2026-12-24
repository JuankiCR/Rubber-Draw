import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ForbiddenError, type BackendAdapter } from '@rubber-draw/domain';
import {
  clearSessionCookie,
  getOptionalUser,
  getSessionToken,
  setSessionCookie,
} from '../auth-helpers.js';
import { ensurePersonalWorkspace } from '../bootstrap.js';
import type { ServerConfig } from '../config.js';

const registerBodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(256),
  displayName: z.string().min(1).max(128),
});

const loginBodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(256),
});

export function registerAuthRoutes(
  app: FastifyInstance,
  adapter: BackendAdapter,
  config: ServerConfig,
): void {
  app.get('/api/health', async () => {
    const backendOk = await adapter.healthcheck();
    return {
      ok: true,
      provider: adapter.providerName,
      backendOk,
    };
  });

  app.get('/api/config', async () => {
    return {
      appName: config.appName,
    };
  });

  app.get('/api/auth/me', async (req) => {
    const user = await getOptionalUser(req, adapter);
    return {
      user,
      allowSelfSignup: config.allowSelfSignup,
    };
  });

  app.post('/api/auth/register', async (req, reply) => {
    if (!config.allowSelfSignup) {
      throw new ForbiddenError('Self-registration is disabled on this server', 'SIGNUP_DISABLED');
    }
    const body = registerBodySchema.parse(req.body);
    const user = await adapter.auth.register({
      email: body.email,
      password: body.password,
      displayName: body.displayName,
      initialRole: 'member',
      initialStatus: 'pending',
    });
    await ensurePersonalWorkspace(adapter, user);
    const session = await adapter.auth.login({
      email: body.email,
      password: body.password,
    });
    setSessionCookie(reply, session.token, session.expiresAt, config);
    return reply.code(201).send({ user: session.user });
  });

  app.post('/api/auth/login', async (req, reply) => {
    const body = loginBodySchema.parse(req.body);
    const session = await adapter.auth.login({
      email: body.email,
      password: body.password,
    });
    if (session.user.status === 'disabled') {
      await adapter.auth.logout(session.token);
      throw new ForbiddenError('Account is disabled', 'USER_DISABLED');
    }
    if (session.user.externalRef) {
      await adapter.auth.logout(session.token);
      throw new ForbiddenError(
        'Managed integration accounts must sign in via SSO',
        'SSO_ONLY_ACCOUNT',
      );
    }
    setSessionCookie(reply, session.token, session.expiresAt, config);
    return { user: session.user };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = getSessionToken(req);
    if (token) {
      await adapter.auth.logout(token);
    }
    clearSessionCookie(reply, config);
    return reply.code(204).send();
  });
}
