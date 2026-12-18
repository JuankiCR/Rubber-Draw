import { describe, expect, it } from 'vitest';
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
