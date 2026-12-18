import type { FastifyInstance } from 'fastify';
import { NotFoundError, type BackendAdapter } from '@rubber-draw/domain';
import type { CollabRoomManager } from '../collab/room-manager.js';

export function registerPublicRoutes(
  app: FastifyInstance,
  adapter: BackendAdapter,
  roomManager: CollabRoomManager,
): void {
  app.get<{ Params: { token: string } }>('/api/public/diagrams/:token', async (req) => {
    const diagram = await adapter.diagrams.getByShareToken(req.params.token);
    if (!diagram) {
      throw new NotFoundError('Shared diagram not found or link revoked');
    }

    const live = roomManager.getLiveState(diagram.id);
    const snapshot = live
      ? { elements: live.elements, appState: live.appState }
      : (await adapter.diagrams.getSceneSnapshot(diagram.id)) ?? {
          elements: [],
          appState: {},
        };

    return {
      metadata: {
        id: diagram.id,
        title: diagram.title,
        revision: live ? live.revision : diagram.revision,
        updatedAt: diagram.updatedAt,
      },
      snapshot,
    };
  });

  app.get<{ Params: { token: string; fileId: string } }>(
    '/api/public/diagrams/:token/assets/:fileId',
    async (req, reply) => {
      const diagram = await adapter.diagrams.getByShareToken(req.params.token);
      if (!diagram) {
        throw new NotFoundError('Shared diagram not found or link revoked');
      }

      const live = roomManager.getLiveState(diagram.id);
      const elements = live
        ? live.elements
        : ((await adapter.diagrams.getSceneSnapshot(diagram.id))?.elements ?? []);

      const isReferenced = elements.some(
        (el) => el.isDeleted !== true && el.fileId === req.params.fileId,
      );
      if (!isReferenced) {
        throw new NotFoundError('Asset not found in this shared diagram');
      }

      const blob = await adapter.blobs.getBlob('assets', req.params.fileId);
      if (!blob) {
        throw new NotFoundError('Asset not found');
      }

      return reply
        .header('Content-Type', blob.contentType)
        .header('Cache-Control', 'public, max-age=3600')
        .send(Buffer.from(blob.data));
    },
  );
}
