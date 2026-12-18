import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  canManage,
  canRead,
  canWrite,
  ForbiddenError,
  NotFoundError,
  type BackendAdapter,
} from '@rubber-draw/domain';
import { requireActiveUser, resolveWorkspaceAccess } from '../auth-helpers.js';

const createProjectSchema = z.object({
  name: z.string().min(1).max(128),
  description: z.string().max(4000).optional(),
});

const updateProjectSchema = z.object({
  name: z.string().min(1).max(128).optional(),
  description: z.string().max(4000).optional(),
});

export function registerProjectRoutes(app: FastifyInstance, adapter: BackendAdapter): void {
  app.get<{ Params: { workspaceId: string } }>(
    '/api/workspaces/:workspaceId/projects',
    async (req) => {
      const user = await requireActiveUser(req, adapter);
      const { permission } = await resolveWorkspaceAccess(adapter, req.params.workspaceId, user);
      if (!canRead(permission)) throw new ForbiddenError('Access denied to workspace');
      const projects = await adapter.projects.listByWorkspace(req.params.workspaceId);
      return { projects };
    },
  );

  app.post<{ Params: { workspaceId: string } }>(
    '/api/workspaces/:workspaceId/projects',
    async (req, reply) => {
      const user = await requireActiveUser(req, adapter);
      const { permission } = await resolveWorkspaceAccess(adapter, req.params.workspaceId, user);
      if (!canWrite(permission)) throw new ForbiddenError('Write permission required');

      const body = createProjectSchema.parse(req.body);
      const project = await adapter.projects.create({
        workspaceId: req.params.workspaceId,
        name: body.name,
        description: body.description,
        createdBy: user.id,
      });
      return reply.code(201).send({ project });
    },
  );

  app.patch<{ Params: { projectId: string } }>('/api/projects/:projectId', async (req) => {
    const user = await requireActiveUser(req, adapter);
    const existing = await adapter.projects.getById(req.params.projectId);
    if (!existing) throw new NotFoundError('Project not found');
    const { permission } = await resolveWorkspaceAccess(adapter, existing.workspaceId, user);
    if (!canWrite(permission)) throw new ForbiddenError('Write permission required');

    const body = updateProjectSchema.parse(req.body);
    const project = await adapter.projects.update(existing.id, body);
    return { project };
  });

  app.delete<{ Params: { projectId: string } }>(
    '/api/projects/:projectId',
    async (req, reply) => {
      const user = await requireActiveUser(req, adapter);
      const existing = await adapter.projects.getById(req.params.projectId);
      if (!existing) throw new NotFoundError('Project not found');
      const { permission } = await resolveWorkspaceAccess(adapter, existing.workspaceId, user);
      if (!canManage(permission)) throw new ForbiddenError('Manage permission required');

      await adapter.projects.delete(existing.id);
      return reply.code(204).send();
    },
  );
}
