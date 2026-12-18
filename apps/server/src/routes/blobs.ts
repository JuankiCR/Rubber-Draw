import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { NotFoundError, ValidationError, type BackendAdapter } from '@rubber-draw/domain';
import { requireActiveUser } from '../auth-helpers.js';

const MAX_ASSET_BYTES = 15 * 1024 * 1024; // 15 MB

const putAssetSchema = z.object({
  contentType: z.string().min(1).max(128),
  dataBase64: z.string().min(1),
});

export function registerBlobRoutes(app: FastifyInstance, adapter: BackendAdapter): void {
  app.put<{ Params: { fileId: string } }>('/api/blobs/assets/:fileId', async (req, reply) => {
    await requireActiveUser(req, adapter);
    const body = putAssetSchema.parse(req.body);
    const buffer = Buffer.from(body.dataBase64, 'base64');
    if (buffer.byteLength > MAX_ASSET_BYTES) {
      throw new ValidationError('Asset exceeds 15MB limit', 'ASSET_TOO_LARGE');
    }

    await adapter.blobs.putBlob({
      bucket: 'assets',
      id: req.params.fileId,
      contentType: body.contentType,
      data: new Uint8Array(buffer),
    });

    return reply.code(201).send({
      id: req.params.fileId,
      contentType: body.contentType,
      size: buffer.byteLength,
    });
  });

  app.get<{ Params: { fileId: string } }>('/api/blobs/assets/:fileId', async (req, reply) => {
    await requireActiveUser(req, adapter);
    const blob = await adapter.blobs.getBlob('assets', req.params.fileId);
    if (!blob) {
      throw new NotFoundError('Asset not found');
    }

    return reply
      .header('Content-Type', blob.contentType)
      .header('Cache-Control', 'private, max-age=86400')
      .send(Buffer.from(blob.data));
  });
}
