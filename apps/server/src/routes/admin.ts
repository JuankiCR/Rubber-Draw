import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type BackendAdapter } from '@rubber-draw/domain';
import { requireAdminUser } from '../auth-helpers.js';
import { ensurePersonalWorkspace } from '../bootstrap.js';

const createUserBodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(256),
  displayName: z.string().min(1).max(128),
  role: z.enum(['admin', 'member']).optional(),
  status: z.enum(['pending', 'active', 'disabled']).optional(),
});

const patchUserBodySchema = z.object({
  status: z.enum(['pending', 'active', 'disabled']).optional(),
  role: z.enum(['admin', 'member']).optional(),
});

export function registerAdminRoutes(app: FastifyInstance, adapter: BackendAdapter): void {
  app.get('/api/admin/users', async (req) => {
    await requireAdminUser(req, adapter);
    const users = await adapter.adminUsers.listUsers();
    return { users };
  });

  app.post('/api/admin/users', async (req, reply) => {
    await requireAdminUser(req, adapter);
    const body = createUserBodySchema.parse(req.body);
    const user = await adapter.adminUsers.createUser({
      email: body.email,
      password: body.password,
      displayName: body.displayName,
      role: body.role ?? 'member',
      status: body.status ?? 'active',
    });
    await ensurePersonalWorkspace(adapter, user);
    return reply.code(201).send({ user });
  });

  app.patch<{ Params: { userId: string } }>('/api/admin/users/:userId', async (req) => {
    await requireAdminUser(req, adapter);
    const body = patchUserBodySchema.parse(req.body);
    const { userId } = req.params;

    let user = null;
    if (body.status !== undefined) {
      user = await adapter.adminUsers.setUserStatus(userId, body.status);
    }
    if (body.role !== undefined) {
      user = await adapter.adminUsers.setUserRole(userId, body.role);
    }
    if (!user) {
      const users = await adapter.adminUsers.listUsers();
      user = users.find((u) => u.id === userId) ?? null;
    }
    return { user };
  });
}
