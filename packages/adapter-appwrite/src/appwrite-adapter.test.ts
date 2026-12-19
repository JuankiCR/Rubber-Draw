import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppwriteException } from 'node-appwrite';
import { runBackendAdapterContractTests } from '@rubber-draw/adapter-contracts';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '@rubber-draw/domain';
import {
  buildSchemaTables,
  createAppwriteAdapter,
  loadAppwriteConfigFromEnv,
  mapAppwriteError,
  toAppwriteFileId,
} from './index.js';

describe('adapter-appwrite helpers & schema', () => {
  it('toAppwriteFileId keeps valid short IDs and deterministically hashes long/special IDs', () => {
    expect(toAppwriteFileId('scene_123')).toBe('scene_123');

    const excalidrawSha1 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4';
    const mapped1 = toAppwriteFileId(excalidrawSha1);
    const mapped2 = toAppwriteFileId(excalidrawSha1);
    expect(mapped1).toBe(mapped2);
    expect(mapped1.length).toBeLessThanOrEqual(36);
    expect(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/.test(mapped1)).toBe(true);

    const special = '_leading-underscore/slash';
    const mappedSpecial = toAppwriteFileId(special);
    expect(mappedSpecial.length).toBeLessThanOrEqual(36);
    expect(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/.test(mappedSpecial)).toBe(true);
  });

  it('mapAppwriteError translates AppwriteException status codes to DomainErrors', () => {
    expect(() => mapAppwriteError(new AppwriteException('bad', 400))).toThrow(ValidationError);
    expect(() => mapAppwriteError(new AppwriteException('unauth', 401))).toThrow(UnauthorizedError);
    expect(() => mapAppwriteError(new AppwriteException('forb', 403))).toThrow(ForbiddenError);
    expect(() => mapAppwriteError(new AppwriteException('miss', 404))).toThrow(NotFoundError);
    expect(() => mapAppwriteError(new AppwriteException('dup', 409))).toThrow(ConflictError);
  });

  it('loadAppwriteConfigFromEnv applies defaults and fails on missing required vars', () => {
    expect(() => loadAppwriteConfigFromEnv({})).toThrow(ValidationError);

    const cfg = loadAppwriteConfigFromEnv({
      APPWRITE_ENDPOINT: 'https://aw.local/v1',
      APPWRITE_PROJECT_ID: 'proj1',
      APPWRITE_API_KEY: 'secret',
    });
    expect(cfg.databaseId).toBe('rubber_draw');
    expect(cfg.scenesBucketId).toBe('scenes');
    expect(cfg.assetsBucketId).toBe('assets');
  });

  it('schema uses explicit Appwrite 2.0 column types (zero legacy "string")', () => {
    const cfg = loadAppwriteConfigFromEnv({
      APPWRITE_ENDPOINT: 'https://aw.local/v1',
      APPWRITE_PROJECT_ID: 'proj1',
      APPWRITE_API_KEY: 'secret',
    });
    const tables = buildSchemaTables(cfg);
    expect(tables).toHaveLength(7);
    for (const table of tables) {
      for (const col of table.columns) {
        expect((col as { type: string }).type).not.toBe('string');
      }
    }
  });
});

describe('AppwriteBackendAdapter.blobs.getBlob (raw fetch)', () => {
  const makeAdapter = () =>
    createAppwriteAdapter(
      loadAppwriteConfigFromEnv({
        APPWRITE_ENDPOINT: 'https://aw.local/v1/',
        APPWRITE_PROJECT_ID: 'proj1',
        APPWRITE_API_KEY: 'secret',
      }),
    );

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns raw UTF-8 bytes when Content-Type is application/json (scene object)', async () => {
    const payload = { elements: [{ id: 'el-1', type: 'rectangle' }], appState: { gridSize: 20 } };
    const rawJson = JSON.stringify(payload);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(rawJson, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const blob = await makeAdapter().blobs.getBlob('scenes', 'scene_123');
    expect(blob).not.toBeNull();
    expect(blob!.contentType).toBe('application/json');
    expect(JSON.parse(Buffer.from(blob!.data).toString('utf8'))).toEqual(payload);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://aw.local/v1/storage/buckets/scenes/files/scene_123/download');
    const headers = init.headers as Record<string, string>;
    expect(headers['X-Appwrite-Project']).toBe('proj1');
    expect(headers['X-Appwrite-Key']).toBe('secret');
    expect(headers['X-Appwrite-Response-Format']).toBe('1.8.0');
  });

  it('returns raw UTF-8 bytes when Content-Type is application/json; charset=utf-8 (library array)', async () => {
    const payload = [{ id: 'lib-1', status: 'published' }];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'content-type': 'application/json; charset=utf-8' },
        }),
      ),
    );

    const blob = await makeAdapter().blobs.getBlob('scenes', 'lib_user_1');
    expect(blob).not.toBeNull();
    expect(blob!.contentType).toBe('application/json; charset=utf-8');
    expect(JSON.parse(Buffer.from(blob!.data).toString('utf8'))).toEqual(payload);
  });

  it('returns exact binary bytes for image/png', async () => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(bytes, {
          status: 200,
          headers: { 'content-type': 'image/png' },
        }),
      ),
    );

    const blob = await makeAdapter().blobs.getBlob('assets', 'img_1');
    expect(blob).not.toBeNull();
    expect(blob!.contentType).toBe('image/png');
    expect(Array.from(blob!.data)).toEqual(Array.from(bytes));
  });

  it('returns null on HTTP 404', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: 'Not found', type: 'storage_file_not_found' }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );

    await expect(makeAdapter().blobs.getBlob('scenes', 'missing')).resolves.toBeNull();
  });

  it('maps HTTP 401 and 403 Appwrite JSON errors to DomainErrors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Invalid key', type: 'general_unauthorized_scope' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        }),
      ).mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Forbidden', type: 'user_unauthorized' }), {
          status: 403,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );

    const adapter = makeAdapter();
    await expect(adapter.blobs.getBlob('scenes', 'id1')).rejects.toThrow(UnauthorizedError);
    await expect(adapter.blobs.getBlob('scenes', 'id2')).rejects.toThrow(ForbiddenError);
  });
});

const liveEndpoint = process.env.APPWRITE_TEST_ENDPOINT;
const liveProjectId = process.env.APPWRITE_TEST_PROJECT_ID;
const liveApiKey = process.env.APPWRITE_TEST_API_KEY;

describe.skipIf(!liveEndpoint || !liveProjectId || !liveApiKey)(
  'AppwriteBackendAdapter live contract tests',
  () => {
    runBackendAdapterContractTests('AppwriteBackendAdapter', async () => {
      const cfg = loadAppwriteConfigFromEnv({
        APPWRITE_ENDPOINT: liveEndpoint,
        APPWRITE_PROJECT_ID: liveProjectId,
        APPWRITE_API_KEY: liveApiKey,
        APPWRITE_DATABASE_ID: process.env.APPWRITE_TEST_DATABASE_ID || 'rubber_draw_test',
        APPWRITE_BUCKET_SCENES_ID: process.env.APPWRITE_TEST_BUCKET_SCENES_ID || 'scenes_test',
        APPWRITE_BUCKET_ASSETS_ID: process.env.APPWRITE_TEST_BUCKET_ASSETS_ID || 'assets_test',
      });
      return {
        adapter: createAppwriteAdapter(cfg),
        cleanup: async () => {},
      };
    });
  },
);
