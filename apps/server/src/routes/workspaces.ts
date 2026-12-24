import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  canManage,
  canRead,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  type BackendAdapter,
} from '@rubber-draw/domain';
import {
  enrichOneWithUserIdentity,
  enrichWithUserIdentity,
  requireActiveUser,
  resolveWorkspaceAccess,
} from '../auth-helpers.js';

const createWorkspaceSchema = z.object({
  name: z.string().min(1).max(128),
  kind: z.enum(['personal', 'organization']).default('organization'),
});

const addMemberSchema = z.object({
  userId: z.string().min(1).optional(),
  email: z.string().email().optional(),
  role: z.enum(['owner', 'editor', 'viewer']),
});

const updateMemberSchema = z.object({
  role: z.enum(['owner', 'editor', 'viewer']),
});

export function registerWorkspaceRoutes(app: FastifyInstance, adapter: BackendAdapter): void {
  app.get('/api/workspaces', async (req) => {
    const user = await requireActiveUser(req, adapter);
    const workspaces = await adapter.workspaces.listForUser(user.id);
    return { workspaces };
  });

  app.post('/api/workspaces', async (req, reply) => {
    const user = await requireActiveUser(req, adapter);
    if (user.externalRef?.startsWith('boffice:')) {
      throw new ForbiddenError(
        'Workspaces are managed by BOFFICE',
        'MANAGED_BY_INTEGRATION',
      );
    }
    const body = createWorkspaceSchema.parse(req.body);
    const workspace = await adapter.workspaces.create({
      name: body.name,
      kind: body.kind,
      ownerUserId: user.id,
    });
    return reply.code(201).send({ workspace });
  });

  app.get<{ Params: { workspaceId: string } }>(
    '/api/workspaces/:workspaceId/members',
    async (req) => {
      const user = await requireActiveUser(req, adapter);
      const { permission } = await resolveWorkspaceAccess(adapter, req.params.workspaceId, user);
      if (!canRead(permission)) throw new ForbiddenError('Access denied to workspace');
      const members = await adapter.workspaces.listMembers(req.params.workspaceId);
      return { members: await enrichWithUserIdentity(adapter, members) };
    },
  );

  app.post<{ Params: { workspaceId: string } }>(
    '/api/workspaces/:workspaceId/members',
    async (req, reply) => {
      const user = await requireActiveUser(req, adapter);
      const { workspace, permission } = await resolveWorkspaceAccess(
        adapter,
        req.params.workspaceId,
        user,
      );
      if (!canManage(permission)) throw new ForbiddenError('Manage permission required');
      if (workspace.externalRef?.startsWith('boffice:')) {
        throw new ForbiddenError(
          'Workspace members are managed by BOFFICE',
          'MANAGED_BY_INTEGRATION',
        );
      }

      const body = addMemberSchema.parse(req.body);
      let targetUserId = body.userId;
      if (!targetUserId && body.email) {
        const found = await adapter.adminUsers.getUserByEmail(body.email);
        if (!found) throw new NotFoundError('User with this email not found');
        targetUserId = found.id;
      }
      if (!targetUserId) {
        throw new ValidationError('Either userId or email must be provided');
      }

      const member = await adapter.workspaces.addMember(
        req.params.workspaceId,
        targetUserId,
        body.role,
      );
      return reply.code(201).send({ member: await enrichOneWithUserIdentity(adapter, member) });
    },
  );

  app.patch<{ Params: { workspaceId: string; userId: string } }>(
    '/api/workspaces/:workspaceId/members/:userId',
    async (req) => {
      const user = await requireActiveUser(req, adapter);
      const { workspace, permission } = await resolveWorkspaceAccess(
        adapter,
        req.params.workspaceId,
        user,
      );
      if (!canManage(permission)) throw new ForbiddenError('Manage permission required');
      if (workspace.externalRef?.startsWith('boffice:')) {
        throw new ForbiddenError(
          'Workspace members are managed by BOFFICE',
          'MANAGED_BY_INTEGRATION',
        );
      }

      const body = updateMemberSchema.parse(req.body);
      const member = await adapter.workspaces.updateMemberRole(
        req.params.workspaceId,
        req.params.userId,
        body.role,
      );
      return { member: await enrichOneWithUserIdentity(adapter, member) };
    },
  );

  app.delete<{ Params: { workspaceId: string; userId: string } }>(
    '/api/workspaces/:workspaceId/members/:userId',
    async (req, reply) => {
      const user = await requireActiveUser(req, adapter);
      const { workspace, permission } = await resolveWorkspaceAccess(
        adapter,
        req.params.workspaceId,
        user,
      );
      if (!canManage(permission)) throw new ForbiddenError('Manage permission required');
      if (workspace.externalRef?.startsWith('boffice:')) {
        throw new ForbiddenError(
          'Workspace members are managed by BOFFICE',
          'MANAGED_BY_INTEGRATION',
        );
      }

      await adapter.workspaces.removeMember(req.params.workspaceId, req.params.userId);
      return reply.code(204).send();
    },
  );
}
