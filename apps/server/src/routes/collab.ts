import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  canRead,
  canWrite,
  ForbiddenError,
  type BackendAdapter,
  type User,
} from '@rubber-draw/domain';
import { requireActiveUser, resolveDiagramAccess } from '../auth-helpers.js';
import type { CollabRoomManager } from '../collab/room-manager.js';

interface CollabAuthContext {
  user: User;
  canWrite: boolean;
}

const collabAuthMap = new WeakMap<FastifyRequest, CollabAuthContext>();

export function registerCollabRoutes(
  app: FastifyInstance,
  adapter: BackendAdapter,
  roomManager: CollabRoomManager,
): void {
  void app.register(async function collabPlugin(scoped) {
    scoped.addHook('preValidation', async (req) => {
      const params = req.params as { diagramId?: string };
      const diagramId = params.diagramId;
      if (!diagramId) {
        throw new ForbiddenError('Missing diagramId');
      }
      const user = await requireActiveUser(req, adapter);
      const { permission } = await resolveDiagramAccess(adapter, diagramId, user);
      if (!canRead(permission)) {
        throw new ForbiddenError('Access denied to diagram');
      }
      collabAuthMap.set(req, {
        user,
        canWrite: canWrite(permission),
      });
    });

    scoped.get<{ Params: { diagramId: string } }>(
      '/ws/collab/:diagramId',
      { websocket: true },
      (socket, req) => {
        const ctx = collabAuthMap.get(req);
        if (!ctx) {
          socket.close();
          return;
        }
        void roomManager.joinRoom({
          diagramId: req.params.diagramId,
          socket,
          user: ctx.user,
          canWrite: ctx.canWrite,
        });
      },
    );
  });
}
