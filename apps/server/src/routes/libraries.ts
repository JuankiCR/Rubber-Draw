import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { canRead, canWrite, ForbiddenError, type BackendAdapter } from '@rubber-draw/domain';
import { requireActiveUser, resolveWorkspaceAccess } from '../auth-helpers.js';

const saveLibrarySchema = z.object({
  items: z.array(z.unknown()),
});

export function registerLibraryRoutes(app: FastifyInstance, adapter: BackendAdapter): void {
  app.get('/api/libraries/user', async (req) => {
    const user = await requireActiveUser(req, adapter);
    const library = await adapter.libraries.getLibrary('user', user.id);
    return { library };
  });

  app.put('/api/libraries/user', async (req) => {
    const user = await requireActiveUser(req, adapter);
    const body = saveLibrarySchema.parse(req.body);
    const library = await adapter.libraries.saveLibrary('user', user.id, body.items);
    return { library };
  });

  app.get<{ Params: { workspaceId: string } }>(
    '/api/libraries/workspace/:workspaceId',
    async (req) => {
      const user = await requireActiveUser(req, adapter);
      const { permission } = await resolveWorkspaceAccess(adapter, req.params.workspaceId, user);
      if (!canRead(permission)) throw new ForbiddenError('Access denied to workspace');
      const library = await adapter.libraries.getLibrary('workspace', req.params.workspaceId);
      return { library };
    },
  );

  app.put<{ Params: { workspaceId: string } }>(
    '/api/libraries/workspace/:workspaceId',
    async (req) => {
      const user = await requireActiveUser(req, adapter);
      const { permission } = await resolveWorkspaceAccess(adapter, req.params.workspaceId, user);
      if (!canWrite(permission)) throw new ForbiddenError('Write permission required');
      const body = saveLibrarySchema.parse(req.body);
      const library = await adapter.libraries.saveLibrary(
        'workspace',
        req.params.workspaceId,
        body.items,
      );
      return { library };
    },
  );
}
