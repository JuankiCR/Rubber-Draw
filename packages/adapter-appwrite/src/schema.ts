import { Client, IndexType, Storage, TablesDB } from 'node-appwrite';
import type { AppwriteAdapterConfig } from './config.js';
import { isAppwriteConflict } from './ids.js';

export type ColumnSpec =
  | { key: string; type: 'varchar'; size: number; required: boolean; xdefault?: string }
  | { key: string; type: 'text'; required: boolean; xdefault?: string }
  | { key: string; type: 'integer'; required: boolean; min?: number; xdefault?: number }
  | { key: string; type: 'datetime'; required: boolean }
  | { key: string; type: 'enum'; elements: string[]; required: boolean; xdefault?: string };

export interface IndexSpec {
  key: string;
  type: IndexType;
  columns: string[];
}

export interface TableSpec {
  tableId: string;
  name: string;
  columns: ColumnSpec[];
  indexes: IndexSpec[];
}

export function buildSchemaTables(config: AppwriteAdapterConfig): TableSpec[] {
  const { tables } = config;
  return [
    {
      tableId: tables.usersProfile,
      name: 'Users Profile',
      columns: [
        { key: 'userId', type: 'varchar', size: 64, required: true },
        { key: 'email', type: 'varchar', size: 255, required: true },
        { key: 'displayName', type: 'varchar', size: 128, required: true },
        { key: 'role', type: 'enum', elements: ['admin', 'member'], required: true },
        { key: 'status', type: 'enum', elements: ['pending', 'active', 'disabled'], required: true },
        { key: 'externalRef', type: 'varchar', size: 128, required: false },
        { key: 'createdAt', type: 'datetime', required: true },
      ],
      indexes: [
        { key: 'idx_users_userId', type: IndexType.Unique, columns: ['userId'] },
        { key: 'idx_users_email', type: IndexType.Unique, columns: ['email'] },
        { key: 'idx_users_externalRef', type: IndexType.Unique, columns: ['externalRef'] },
      ],
    },
    {
      tableId: tables.workspaces,
      name: 'Workspaces',
      columns: [
        { key: 'name', type: 'varchar', size: 128, required: true },
        { key: 'kind', type: 'enum', elements: ['personal', 'organization'], required: true },
        { key: 'ownerUserId', type: 'varchar', size: 64, required: true },
        { key: 'externalRef', type: 'varchar', size: 128, required: false },
        { key: 'createdAt', type: 'datetime', required: true },
      ],
      indexes: [
        { key: 'idx_workspaces_owner', type: IndexType.Key, columns: ['ownerUserId'] },
        { key: 'idx_workspaces_externalRef', type: IndexType.Unique, columns: ['externalRef'] },
      ],
    },
    {
      tableId: tables.workspaceMembers,
      name: 'Workspace Members',
      columns: [
        { key: 'workspaceId', type: 'varchar', size: 64, required: true },
        { key: 'userId', type: 'varchar', size: 64, required: true },
        { key: 'role', type: 'enum', elements: ['owner', 'editor', 'viewer'], required: true },
        { key: 'joinedAt', type: 'datetime', required: true },
      ],
      indexes: [
        { key: 'idx_wsm_unique', type: IndexType.Unique, columns: ['workspaceId', 'userId'] },
        { key: 'idx_wsm_user', type: IndexType.Key, columns: ['userId'] },
      ],
    },
    {
      tableId: tables.projects,
      name: 'Projects',
      columns: [
        { key: 'workspaceId', type: 'varchar', size: 64, required: true },
        { key: 'name', type: 'varchar', size: 128, required: true },
        { key: 'description', type: 'text', required: false },
        { key: 'createdBy', type: 'varchar', size: 64, required: true },
        { key: 'createdAt', type: 'datetime', required: true },
        { key: 'updatedAt', type: 'datetime', required: true },
      ],
      indexes: [
        { key: 'idx_projects_ws', type: IndexType.Key, columns: ['workspaceId'] },
      ],
    },
    {
      tableId: tables.diagrams,
      name: 'Diagrams',
      columns: [
        { key: 'projectId', type: 'varchar', size: 64, required: true },
        { key: 'workspaceId', type: 'varchar', size: 64, required: true },
        { key: 'title', type: 'varchar', size: 255, required: true },
        { key: 'revision', type: 'integer', required: true, min: 0 },
        { key: 'sceneBlobId', type: 'varchar', size: 128, required: false },
        { key: 'thumbnailBlobId', type: 'varchar', size: 128, required: false },
        { key: 'visibility', type: 'enum', elements: ['private', 'workspace', 'public_link'], required: true },
        { key: 'shareToken', type: 'varchar', size: 128, required: false },
        { key: 'createdBy', type: 'varchar', size: 64, required: true },
        { key: 'updatedBy', type: 'varchar', size: 64, required: true },
        { key: 'createdAt', type: 'datetime', required: true },
        { key: 'updatedAt', type: 'datetime', required: true },
      ],
      indexes: [
        { key: 'idx_diagrams_project', type: IndexType.Key, columns: ['projectId'] },
        { key: 'idx_diagrams_ws', type: IndexType.Key, columns: ['workspaceId'] },
        { key: 'idx_diagrams_shareToken', type: IndexType.Unique, columns: ['shareToken'] },
      ],
    },
    {
      tableId: tables.diagramGrants,
      name: 'Diagram Grants',
      columns: [
        { key: 'diagramId', type: 'varchar', size: 64, required: true },
        { key: 'userId', type: 'varchar', size: 64, required: true },
        { key: 'permission', type: 'enum', elements: ['read', 'write'], required: true },
        { key: 'grantedBy', type: 'varchar', size: 64, required: true },
        { key: 'createdAt', type: 'datetime', required: true },
      ],
      indexes: [
        { key: 'idx_grants_unique', type: IndexType.Unique, columns: ['diagramId', 'userId'] },
        { key: 'idx_grants_diagram', type: IndexType.Key, columns: ['diagramId'] },
      ],
    },
    {
      tableId: tables.libraries,
      name: 'Libraries',
      columns: [
        { key: 'scope', type: 'enum', elements: ['user', 'workspace'], required: true },
        { key: 'scopeId', type: 'varchar', size: 64, required: true },
        { key: 'blobId', type: 'varchar', size: 128, required: true },
        { key: 'revision', type: 'integer', required: true, min: 0 },
        { key: 'updatedAt', type: 'datetime', required: true },
      ],
      indexes: [
        { key: 'idx_libraries_scope', type: IndexType.Unique, columns: ['scope', 'scopeId'] },
      ],
    },
  ];
}

async function ignoreConflict(fn: () => Promise<unknown>): Promise<boolean> {
  try {
    await fn();
    return true;
  } catch (err) {
    if (isAppwriteConflict(err)) {
      return false;
    }
    throw err;
  }
}

async function ensureColumn(
  tablesDB: TablesDB,
  databaseId: string,
  tableId: string,
  col: ColumnSpec,
): Promise<boolean> {
  return ignoreConflict(async () => {
    switch (col.type) {
      case 'varchar':
        await tablesDB.createVarcharColumn({
          databaseId,
          tableId,
          key: col.key,
          size: col.size,
          required: col.required,
          xdefault: col.xdefault,
        });
        break;
      case 'text':
        await tablesDB.createTextColumn({
          databaseId,
          tableId,
          key: col.key,
          required: col.required,
          xdefault: col.xdefault,
        });
        break;
      case 'integer':
        await tablesDB.createIntegerColumn({
          databaseId,
          tableId,
          key: col.key,
          required: col.required,
          min: col.min,
          xdefault: col.xdefault,
        });
        break;
      case 'datetime':
        await tablesDB.createDatetimeColumn({
          databaseId,
          tableId,
          key: col.key,
          required: col.required,
        });
        break;
      case 'enum':
        await tablesDB.createEnumColumn({
          databaseId,
          tableId,
          key: col.key,
          elements: col.elements,
          required: col.required,
          xdefault: col.xdefault,
        });
        break;
    }
  });
}

async function waitForColumnsAvailable(
  tablesDB: TablesDB,
  databaseId: string,
  tableId: string,
  expectedCount: number,
): Promise<void> {
  const maxAttempts = 20;
  for (let i = 0; i < maxAttempts; i++) {
    const table = await tablesDB.getTable({ databaseId, tableId });
    const cols = (table as { columns?: Array<{ status?: string }> }).columns ?? [];
    if (cols.length >= expectedCount && cols.every((c) => !c.status || c.status === 'available')) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

export async function setupAppwriteSchema(
  config: AppwriteAdapterConfig,
  log: (msg: string) => void = console.log,
): Promise<void> {
  const client = new Client()
    .setEndpoint(config.endpoint)
    .setProject(config.projectId)
    .setKey(config.apiKey);

  const tablesDB = new TablesDB(client);
  const storage = new Storage(client);

  const createdDb = await ignoreConflict(() =>
    tablesDB.create({ databaseId: config.databaseId, name: 'Rubber-Draw' }),
  );
  log(createdDb ? `Database '${config.databaseId}' created.` : `Database '${config.databaseId}' already exists.`);

  const tableSpecs = buildSchemaTables(config);
  for (const spec of tableSpecs) {
    const createdTable = await ignoreConflict(() =>
      tablesDB.createTable({
        databaseId: config.databaseId,
        tableId: spec.tableId,
        name: spec.name,
        permissions: [],
        rowSecurity: false,
        enabled: true,
      }),
    );
    log(createdTable ? `Table '${spec.tableId}' created.` : `Table '${spec.tableId}' already exists.`);

    for (const col of spec.columns) {
      await ensureColumn(tablesDB, config.databaseId, spec.tableId, col);
    }

    await waitForColumnsAvailable(tablesDB, config.databaseId, spec.tableId, spec.columns.length);

    for (const idx of spec.indexes) {
      await ignoreConflict(() =>
        tablesDB.createIndex({
          databaseId: config.databaseId,
          tableId: spec.tableId,
          key: idx.key,
          type: idx.type,
          columns: idx.columns,
        }),
      );
    }
  }

  for (const bucket of [
    { id: config.scenesBucketId, name: 'Scenes & Libraries' },
    { id: config.assetsBucketId, name: 'Assets & Thumbnails' },
  ]) {
    const createdBucket = await ignoreConflict(() =>
      storage.createBucket({
        bucketId: bucket.id,
        name: bucket.name,
        permissions: [],
        fileSecurity: false,
        enabled: true,
      }),
    );
    log(createdBucket ? `Bucket '${bucket.id}' created.` : `Bucket '${bucket.id}' already exists.`);
  }
}
