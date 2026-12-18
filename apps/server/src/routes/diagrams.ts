import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  canManage,
  canRead,
  canWrite,
  evaluateDiagramPermission,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  type BackendAdapter,
  type ExcalidrawElementLike,
} from '@rubber-draw/domain';
import {
  enrichOneWithUserIdentity,
  enrichWithUserIdentity,
  requireActiveUser,
  resolveDiagramAccess,
  resolveWorkspaceAccess,
} from '../auth-helpers.js';
import type { CollabRoomManager } from '../collab/room-manager.js';

const snapshotSchema = z.object({
  elements: z.array(z.record(z.unknown())),
  appState: z.record(z.unknown()).default({}),
});

const createDiagramSchema = z.object({
  title: z.string().min(1).max(255),
  visibility: z.enum(['private', 'workspace', 'public_link']).default('workspace'),
  initialSnapshot: snapshotSchema.optional(),
});

const updateDiagramSchema = z.object({
  title: z.string().min(1).max(255).optional(),
  visibility: z.enum(['private', 'workspace', 'public_link']).optional(),
  thumbnailBlobId: z.string().nullable().optional(),
});

const saveSnapshotBodySchema = z.object({
  expectedRevision: z.number().int().min(0),
  snapshot: snapshotSchema,
});

const upsertGrantSchema = z.object({
  userId: z.string().min(1).optional(),
  email: z.string().email().optional(),
  permission: z.enum(['read', 'write']),
});

export function registerDiagramRoutes(
  app: FastifyInstance,
  adapter: BackendAdapter,
  roomManager: CollabRoomManager,
): void {
  app.get<{ Params: { projectId: string } }>(
    '/api/projects/:projectId/diagrams',
    async (req) => {
      const user = await requireActiveUser(req, adapter);
      const project = await adapter.projects.getById(req.params.projectId);
      if (!project) throw new NotFoundError('Project not found');
      const { workspace, permission: wsPerm } = await resolveWorkspaceAccess(
        adapter,
        project.workspaceId,
        user,
      );
      if (!canRead(wsPerm)) throw new ForbiddenError('Access denied to project');

      const workspaceMember = await adapter.workspaces.getMember(workspace.id, user.id);
      const allDiagrams = await adapter.diagrams.listByProject(project.id);

      const visible: typeof allDiagrams = [];
      for (const diagram of allDiagrams) {
        const grant =
          diagram.visibility === 'private'
            ? (await adapter.diagrams.listGrants(diagram.id)).find((g) => g.userId === user.id) ??
              null
            : null;
        const perm = evaluateDiagramPermission({
          user,
          workspace,
          workspaceMember,
          diagram,
          grant,
        });
        if (canRead(perm)) {
          visible.push(diagram);
        }
      }

      return { diagrams: visible };
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/projects/:projectId/diagrams',
    async (req, reply) => {
      const user = await requireActiveUser(req, adapter);
      const project = await adapter.projects.getById(req.params.projectId);
      if (!project) throw new NotFoundError('Project not found');
      const { permission } = await resolveWorkspaceAccess(adapter, project.workspaceId, user);
      if (!canWrite(permission)) throw new ForbiddenError('Write permission required');

      const body = createDiagramSchema.parse(req.body);
      const diagram = await adapter.diagrams.create({
        projectId: project.id,
        workspaceId: project.workspaceId,
        title: body.title,
        visibility: body.visibility,
        createdBy: user.id,
        initialSnapshot: body.initialSnapshot
          ? {
              elements: body.initialSnapshot.elements as ExcalidrawElementLike[],
              appState: body.initialSnapshot.appState,
            }
          : undefined,
      });
      return reply.code(201).send({ diagram });
    },
  );

  app.get<{ Params: { diagramId: string } }>('/api/diagrams/:diagramId', async (req) => {
    const user = await requireActiveUser(req, adapter);
    const { diagram, permission } = await resolveDiagramAccess(
      adapter,
      req.params.diagramId,
      user,
    );
    if (!canRead(permission)) throw new ForbiddenError('Access denied to diagram');

    const live = roomManager.getLiveState(diagram.id);
    if (live) {
      return {
        metadata: { ...diagram, revision: live.revision },
        snapshot: { elements: live.elements, appState: live.appState },
        permission,
      };
    }

    const snapshot = (await adapter.diagrams.getSceneSnapshot(diagram.id)) ?? {
      elements: [],
      appState: {},
    };
    return { metadata: diagram, snapshot, permission };
  });

  app.patch<{ Params: { diagramId: string } }>('/api/diagrams/:diagramId', async (req) => {
    const user = await requireActiveUser(req, adapter);
    const { diagram, permission } = await resolveDiagramAccess(
      adapter,
      req.params.diagramId,
      user,
    );
    if (!canWrite(permission)) throw new ForbiddenError('Write permission required');

    const body = updateDiagramSchema.parse(req.body);
    if (body.visibility !== undefined && body.visibility !== diagram.visibility) {
      if (!canManage(permission)) {
        throw new ForbiddenError('Manage permission required to change visibility');
      }
    }

    const metadata = await adapter.diagrams.updateMetadata(diagram.id, {
      title: body.title,
      visibility: body.visibility,
      thumbnailBlobId: body.thumbnailBlobId,
      updatedBy: user.id,
    });
    return { metadata };
  });

  app.put<{ Params: { diagramId: string } }>(
    '/api/diagrams/:diagramId/snapshot',
    async (req) => {
      const user = await requireActiveUser(req, adapter);
      const { diagram, permission } = await resolveDiagramAccess(
        adapter,
        req.params.diagramId,
        user,
      );
      if (!canWrite(permission)) throw new ForbiddenError('Write permission required');

      const body = saveSnapshotBodySchema.parse(req.body);
      const snapshot = {
        elements: body.snapshot.elements as ExcalidrawElementLike[],
        appState: body.snapshot.appState,
      };
      const metadata = await adapter.diagrams.saveSceneSnapshot({
        diagramId: diagram.id,
        expectedRevision: body.expectedRevision,
        snapshot,
        updatedBy: user.id,
      });
      roomManager.syncExternalSnapshot(diagram.id, metadata.revision, snapshot);
      return { metadata };
    },
  );

  app.delete<{ Params: { diagramId: string } }>(
    '/api/diagrams/:diagramId',
    async (req, reply) => {
      const user = await requireActiveUser(req, adapter);
      const { diagram, permission } = await resolveDiagramAccess(
        adapter,
        req.params.diagramId,
        user,
      );
      if (!canManage(permission)) throw new ForbiddenError('Manage permission required');

      roomManager.closeRoom(diagram.id);
      await adapter.diagrams.delete(diagram.id);
      return reply.code(204).send();
    },
  );

  app.get<{ Params: { diagramId: string } }>(
    '/api/diagrams/:diagramId/grants',
    async (req) => {
      const user = await requireActiveUser(req, adapter);
      const { diagram, permission } = await resolveDiagramAccess(
        adapter,
        req.params.diagramId,
        user,
      );
      if (!canManage(permission)) throw new ForbiddenError('Manage permission required');

      const grants = await adapter.diagrams.listGrants(diagram.id);
      return { grants: await enrichWithUserIdentity(adapter, grants) };
    },
  );

  app.put<{ Params: { diagramId: string } }>(
    '/api/diagrams/:diagramId/grants',
    async (req) => {
      const user = await requireActiveUser(req, adapter);
      const { diagram, permission } = await resolveDiagramAccess(
        adapter,
        req.params.diagramId,
        user,
      );
      if (!canManage(permission)) throw new ForbiddenError('Manage permission required');

      const body = upsertGrantSchema.parse(req.body);
      let targetUserId = body.userId;
      if (!targetUserId && body.email) {
        const found = await adapter.adminUsers.getUserByEmail(body.email);
        if (!found) throw new NotFoundError('User with this email not found');
        targetUserId = found.id;
      }
      if (!targetUserId) {
        throw new ValidationError('Either userId or email must be provided');
      }

      const grant = await adapter.diagrams.upsertGrant(
        diagram.id,
        targetUserId,
        body.permission,
        user.id,
      );
      return { grant: await enrichOneWithUserIdentity(adapter, grant) };
    },
  );

  app.delete<{ Params: { diagramId: string; userId: string } }>(
    '/api/diagrams/:diagramId/grants/:userId',
    async (req, reply) => {
      const user = await requireActiveUser(req, adapter);
      const { diagram, permission } = await resolveDiagramAccess(
        adapter,
        req.params.diagramId,
        user,
      );
      if (!canManage(permission)) throw new ForbiddenError('Manage permission required');

      await adapter.diagrams.removeGrant(diagram.id, req.params.userId);
      return reply.code(204).send();
    },
  );

  app.post<{ Params: { diagramId: string } }>(
    '/api/diagrams/:diagramId/share',
    async (req) => {
      const user = await requireActiveUser(req, adapter);
      const { diagram, permission } = await resolveDiagramAccess(
        adapter,
        req.params.diagramId,
        user,
      );
      if (!canManage(permission)) throw new ForbiddenError('Manage permission required');

      const shareToken = randomBytes(24).toString('base64url');
      const metadata = await adapter.diagrams.setShareToken(diagram.id, shareToken, user.id);
      return { metadata, shareToken };
    },
  );

  app.delete<{ Params: { diagramId: string } }>(
    '/api/diagrams/:diagramId/share',
    async (req) => {
      const user = await requireActiveUser(req, adapter);
      const { diagram, permission } = await resolveDiagramAccess(
        adapter,
        req.params.diagramId,
        user,
      );
      if (!canManage(permission)) throw new ForbiddenError('Manage permission required');

      const metadata = await adapter.diagrams.setShareToken(diagram.id, null, user.id);
      return { metadata };
    },
  );
}
