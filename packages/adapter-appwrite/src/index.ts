export {
  DEFAULT_APPWRITE_TABLES,
  loadAppwriteConfigFromEnv,
  type AppwriteAdapterConfig,
  type AppwriteTableIds,
} from './config.js';
export {
  isAppwriteConflict,
  isAppwriteNotFound,
  mapAppwriteError,
  toAppwriteFileId,
} from './ids.js';
export {
  buildSchemaTables,
  setupAppwriteSchema,
  type ColumnSpec,
  type IndexSpec,
  type TableSpec,
} from './schema.js';
export {
  AppwriteBackendAdapter,
  createAppwriteAdapter,
} from './appwrite-adapter.js';
