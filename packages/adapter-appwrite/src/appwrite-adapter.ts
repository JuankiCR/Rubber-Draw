import { randomUUID } from 'node:crypto';
import { Account, AppwriteException, Client, ID, Query, Storage, TablesDB, Users, type Models } from 'node-appwrite';
import { InputFile } from 'node-appwrite/file';
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  type AdminUserPort,
  type AuthPort,
  type AuthSession,
  type BackendAdapter,
  type BlobBucket,
  type BlobRecord,
  type BlobStoragePort,
  type CreateAdminUserInput,
  type CreateDiagramInput,
  type CreateProjectInput,
  type CreateWorkspaceInput,
  type DiagramGrant,
  type DiagramMetadata,
  type DiagramPermission,
  type DiagramRepository,
  type DiagramVisibility,
  type LibraryRecord,
  type LibraryRepository,
  type LibraryScope,
  type LoginInput,
  type Project,
  type ProjectRepository,
  type PutBlobInput,
  type RegisterInput,
  type SaveSceneSnapshotInput,
  type SceneSnapshot,
  type UpdateDiagramMetadataInput,
  type UpdateProjectInput,
  type User,
  type UserRole,
  type UserStatus,
  type Workspace,
  type WorkspaceKind,
  type WorkspaceMember,
  type WorkspaceRepository,
  type WorkspaceRole,
} from '@rubber-draw/domain';
import type { AppwriteAdapterConfig } from './config.js';
import { isAppwriteNotFound, mapAppwriteError, toAppwriteFileId } from './ids.js';

interface UserProfileRow extends Models.Row {
  userId: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  externalRef?: string | null;
  createdAt: string;
}

interface WorkspaceRow extends Models.Row {
  name: string;
  kind: WorkspaceKind;
  ownerUserId: string;
  externalRef?: string | null;
  createdAt: string;
}

interface WorkspaceMemberRow extends Models.Row {
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  joinedAt: string;
}

interface ProjectRow extends Models.Row {
  workspaceId: string;
  name: string;
  description?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

interface DiagramRow extends Models.Row {
  projectId: string;
  workspaceId: string;
  title: string;
  revision: number;
  sceneBlobId?: string | null;
  thumbnailBlobId?: string | null;
  visibility: DiagramVisibility;
  shareToken?: string | null;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

interface DiagramGrantRow extends Models.Row {
  diagramId: string;
  userId: string;
  permission: DiagramPermission;
  grantedBy: string;
  createdAt: string;
}

interface LibraryRow extends Models.Row {
  scope: LibraryScope;
  scopeId: string;
  blobId: string;
  revision: number;
  updatedAt: string;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function toUser(row: UserProfileRow): User {
  return {
    id: row.userId,
    email: row.email,
    displayName: row.displayName,
    role: row.role,
    status: row.status,
    externalRef: row.externalRef ?? null,
    createdAt: row.createdAt,
  };
}

function toWorkspace(row: WorkspaceRow): Workspace {
  return {
    id: row.$id,
    name: row.name,
    kind: row.kind,
    ownerUserId: row.ownerUserId,
    externalRef: row.externalRef ?? null,
    createdAt: row.createdAt,
  };
}

function toWorkspaceMember(row: WorkspaceMemberRow): WorkspaceMember {
  return {
    workspaceId: row.workspaceId,
    userId: row.userId,
    role: row.role,
    joinedAt: row.joinedAt,
  };
}

function toProject(row: ProjectRow): Project {
  return {
    id: row.$id,
    workspaceId: row.workspaceId,
    name: row.name,
    description: row.description ?? '',
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toDiagramMetadata(row: DiagramRow): DiagramMetadata {
  return {
    id: row.$id,
    projectId: row.projectId,
    workspaceId: row.workspaceId,
    title: row.title,
    revision: row.revision,
    sceneBlobId: row.sceneBlobId ?? null,
    thumbnailBlobId: row.thumbnailBlobId ?? null,
    visibility: row.visibility,
    shareToken: row.shareToken ?? null,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toGrant(row: DiagramGrantRow): DiagramGrant {
  return {
    diagramId: row.diagramId,
    userId: row.userId,
    permission: row.permission,
    grantedBy: row.grantedBy,
    createdAt: row.createdAt,
  };
}

export class AppwriteBackendAdapter implements BackendAdapter {
  readonly providerName = 'appwrite';
  readonly auth: AuthPort;
  readonly adminUsers: AdminUserPort;
  readonly workspaces: WorkspaceRepository;
  readonly projects: ProjectRepository;
  readonly diagrams: DiagramRepository;
  readonly libraries: LibraryRepository;
  readonly blobs: BlobStoragePort;

  private readonly config: AppwriteAdapterConfig;
  private readonly adminClient: Client;
  private readonly adminTablesDB: TablesDB;
  private readonly adminStorage: Storage;
  private readonly adminUsersService: Users;
  private readonly adminAccount: Account;

  constructor(config: AppwriteAdapterConfig) {
    this.config = config;
    this.adminClient = new Client()
      .setEndpoint(config.endpoint)
      .setProject(config.projectId)
      .setKey(config.apiKey);

    this.adminTablesDB = new TablesDB(this.adminClient);
    this.adminStorage = new Storage(this.adminClient);
    this.adminUsersService = new Users(this.adminClient);
    this.adminAccount = new Account(this.adminClient);

    this.blobs = {
      putBlob: (input) => this.putBlobImpl(input),
      getBlob: (bucket, id) => this.getBlobImpl(bucket, id),
      deleteBlob: (bucket, id) => this.deleteBlobImpl(bucket, id),
    };

    this.auth = {
      register: (input) => this.registerImpl(input),
      login: (input) => this.loginImpl(input),
      createSessionForUser: (userId) => this.createSessionForUserImpl(userId),
      logout: (token) => this.logoutImpl(token),
      getSessionUser: (token) => this.getSessionUserImpl(token),
    };

    this.adminUsers = {
      createUser: (input) => this.createAdminUserImpl(input),
      listUsers: () => this.listUsersImpl(),
      getUserByEmail: (email) => this.getUserByEmailImpl(email),
      getUserByExternalRef: (externalRef) => this.getUserByExternalRefImpl(externalRef),
      updateDisplayName: (userId, displayName) => this.updateDisplayNameImpl(userId, displayName),
      setUserStatus: (userId, status) => this.setUserStatusImpl(userId, status),
      setUserRole: (userId, role) => this.setUserRoleImpl(userId, role),
    };

    this.workspaces = {
      create: (input) => this.createWorkspaceImpl(input),
      listForUser: (userId) => this.listWorkspacesForUserImpl(userId),
      getById: (workspaceId) => this.getWorkspaceByIdImpl(workspaceId),
      getByExternalRef: (externalRef) => this.getWorkspaceByExternalRefImpl(externalRef),
      updateName: (workspaceId, name) => this.updateWorkspaceNameImpl(workspaceId, name),
      listMembers: (workspaceId) => this.listWorkspaceMembersImpl(workspaceId),
      getMember: (workspaceId, userId) => this.getWorkspaceMemberImpl(workspaceId, userId),
      addMember: (workspaceId, userId, role) => this.addWorkspaceMemberImpl(workspaceId, userId, role),
      updateMemberRole: (workspaceId, userId, role) =>
        this.updateWorkspaceMemberRoleImpl(workspaceId, userId, role),
      removeMember: (workspaceId, userId) => this.removeWorkspaceMemberImpl(workspaceId, userId),
    };

    this.projects = {
      create: (input) => this.createProjectImpl(input),
      listByWorkspace: (workspaceId) => this.listProjectsByWorkspaceImpl(workspaceId),
      getById: (projectId) => this.getProjectByIdImpl(projectId),
      update: (projectId, input) => this.updateProjectImpl(projectId, input),
      delete: (projectId) => this.deleteProjectImpl(projectId),
    };

    this.diagrams = {
      create: (input) => this.createDiagramImpl(input),
      listByProject: (projectId) => this.listDiagramsByProjectImpl(projectId),
      getMetadata: (diagramId) => this.getDiagramMetadataImpl(diagramId),
      updateMetadata: (diagramId, input) => this.updateDiagramMetadataImpl(diagramId, input),
      saveSceneSnapshot: (input) => this.saveSceneSnapshotImpl(input),
      getSceneSnapshot: (diagramId) => this.getSceneSnapshotImpl(diagramId),
      delete: (diagramId) => this.deleteDiagramImpl(diagramId),
      listGrants: (diagramId) => this.listGrantsImpl(diagramId),
      upsertGrant: (diagramId, userId, permission, grantedBy) =>
        this.upsertGrantImpl(diagramId, userId, permission, grantedBy),
      removeGrant: (diagramId, userId) => this.removeGrantImpl(diagramId, userId),
      setShareToken: (diagramId, shareToken, updatedBy) =>
        this.setShareTokenImpl(diagramId, shareToken, updatedBy),
      getByShareToken: (shareToken) => this.getByShareTokenImpl(shareToken),
    };

    this.libraries = {
      getLibrary: (scope, scopeId) => this.getLibraryImpl(scope, scopeId),
      saveLibrary: (scope, scopeId, items) => this.saveLibraryImpl(scope, scopeId, items),
    };
  }

  private bucketId(bucket: BlobBucket): string {
    return bucket === 'scenes' ? this.config.scenesBucketId : this.config.assetsBucketId;
  }

  private createSessionClient(sessionToken: string): Client {
    return new Client()
      .setEndpoint(this.config.endpoint)
      .setProject(this.config.projectId)
      .setSession(sessionToken);
  }

  async healthcheck(): Promise<boolean> {
    try {
      await this.adminTablesDB.get({ databaseId: this.config.databaseId });
      return true;
    } catch {
      return false;
    }
  }

  private async putBlobImpl(input: PutBlobInput): Promise<BlobRecord> {
    const bucketId = this.bucketId(input.bucket);
    const fileId = toAppwriteFileId(input.id);
    const file = InputFile.fromBuffer(Buffer.from(input.data), fileId);
    try {
      try {
        await this.adminStorage.deleteFile({ bucketId, fileId });
      } catch (err) {
        if (!isAppwriteNotFound(err)) throw err;
      }
      await this.adminStorage.createFile({
        bucketId,
        fileId,
        file,
        permissions: [],
      });
      return {
        id: input.id,
        bucket: input.bucket,
        contentType: input.contentType,
        data: new Uint8Array(input.data),
      };
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async getBlobImpl(bucket: BlobBucket, id: string): Promise<BlobRecord | null> {
    const bucketId = this.bucketId(bucket);
    const fileId = toAppwriteFileId(id);
    const url = `${this.config.endpoint.replace(/\/+$/, '')}/storage/buckets/${encodeURIComponent(bucketId)}/files/${encodeURIComponent(fileId)}/download`;
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'X-Appwrite-Project': this.config.projectId,
          'X-Appwrite-Key': this.config.apiKey,
          'X-Appwrite-Response-Format': '1.8.0',
        },
      });
      if (response.status === 404) return null;
      if (!response.ok) {
        const errorText = await response.text();
        let parsed: { message?: string; type?: string } | null = null;
        try {
          parsed = JSON.parse(errorText) as { message?: string; type?: string };
        } catch {
          parsed = null;
        }
        throw new AppwriteException(
          parsed?.message || errorText || response.statusText || 'Appwrite file download failed',
          response.status,
          parsed?.type || '',
          errorText,
        );
      }
      const data = new Uint8Array(await response.arrayBuffer());
      const contentType = response.headers.get('content-type')?.trim() || 'application/octet-stream';
      return { id, bucket, contentType, data };
    } catch (err) {
      if (isAppwriteNotFound(err)) return null;
      mapAppwriteError(err);
    }
  }

  private async deleteBlobImpl(bucket: BlobBucket, id: string): Promise<void> {
    const bucketId = this.bucketId(bucket);
    const fileId = toAppwriteFileId(id);
    try {
      await this.adminStorage.deleteFile({ bucketId, fileId });
    } catch (err) {
      if (isAppwriteNotFound(err)) return;
      mapAppwriteError(err);
    }
  }

  private async getProfileByUserId(userId: string): Promise<UserProfileRow | null> {
    const res = await this.adminTablesDB.listRows<UserProfileRow>({
      databaseId: this.config.databaseId,
      tableId: this.config.tables.usersProfile,
      queries: [Query.equal('userId', userId), Query.limit(1)],
    });
    return res.rows[0] ?? null;
  }

  private async registerImpl(input: RegisterInput): Promise<User> {
    const email = normalizeEmail(input.email);
    try {
      const existing = await this.getUserByEmailImpl(email);
      if (existing) {
        throw new ConflictError('A user with this email already exists', 'EMAIL_EXISTS');
      }
      const externalRef = input.externalRef?.trim() || null;
      if (externalRef) {
        const existingRef = await this.getUserByExternalRefImpl(externalRef);
        if (existingRef) {
          throw new ConflictError(
            'A user with this externalRef already exists',
            'EXTERNAL_REF_EXISTS',
          );
        }
      }
      const created = await this.adminUsersService.create({
        userId: ID.unique(),
        email,
        password: input.password,
        name: input.displayName.trim() || email,
      });
      const role: UserRole = input.initialRole ?? 'member';
      const status: UserStatus = input.initialStatus ?? 'pending';
      const now = new Date().toISOString();
      const data: Omit<UserProfileRow, keyof Models.Row> = {
        userId: created.$id,
        email,
        displayName: input.displayName.trim() || email,
        role,
        status,
        createdAt: now,
        ...(externalRef ? { externalRef } : {}),
      };
      const row = await this.adminTablesDB.createRow<UserProfileRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.usersProfile,
        rowId: created.$id,
        data,
      });
      return toUser(row);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private createAdminUserImpl(input: CreateAdminUserInput): Promise<User> {
    return this.registerImpl({
      email: input.email,
      password: input.password,
      displayName: input.displayName,
      initialRole: input.role ?? 'member',
      initialStatus: input.status ?? 'active',
      externalRef: input.externalRef ?? null,
    });
  }

  private async loginImpl(input: LoginInput): Promise<AuthSession> {
    const email = normalizeEmail(input.email);
    try {
      const session = await this.adminAccount.createEmailPasswordSession({
        email,
        password: input.password,
      });
      const profile = await this.getProfileByUserId(session.userId);
      if (!profile) {
        throw new UnauthorizedError('User profile not found', 'PROFILE_MISSING');
      }
      return {
        token: session.secret,
        user: toUser(profile),
        expiresAt: session.expire,
      };
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async createSessionForUserImpl(userId: string): Promise<AuthSession> {
    try {
      const profile = await this.getProfileByUserId(userId);
      if (!profile) {
        throw new NotFoundError('User not found');
      }
      const session = await this.adminUsersService.createSession({ userId });
      return {
        token: session.secret,
        user: toUser(profile),
        expiresAt: session.expire,
      };
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async logoutImpl(sessionToken: string): Promise<void> {
    if (!sessionToken) return;
    try {
      const account = new Account(this.createSessionClient(sessionToken));
      await account.deleteSession({ sessionId: 'current' });
    } catch (err) {
      if (isAppwriteNotFound(err)) return;
      // Treat already-expired session as logged out
      return;
    }
  }

  private async getSessionUserImpl(sessionToken: string): Promise<User | null> {
    if (!sessionToken) return null;
    try {
      const account = new Account(this.createSessionClient(sessionToken));
      const appwriteUser = await account.get();
      const profile = await this.getProfileByUserId(appwriteUser.$id);
      return profile ? toUser(profile) : null;
    } catch {
      return null;
    }
  }

  private async listUsersImpl(): Promise<User[]> {
    try {
      const res = await this.adminTablesDB.listRows<UserProfileRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.usersProfile,
        queries: [Query.limit(100)],
      });
      return res.rows.map(toUser);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async getUserByEmailImpl(email: string): Promise<User | null> {
    try {
      const res = await this.adminTablesDB.listRows<UserProfileRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.usersProfile,
        queries: [Query.equal('email', normalizeEmail(email)), Query.limit(1)],
      });
      return res.rows[0] ? toUser(res.rows[0]) : null;
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async getUserByExternalRefImpl(externalRef: string): Promise<User | null> {
    const norm = externalRef.trim();
    if (!norm) return null;
    try {
      const res = await this.adminTablesDB.listRows<UserProfileRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.usersProfile,
        queries: [Query.equal('externalRef', norm), Query.limit(1)],
      });
      return res.rows[0] ? toUser(res.rows[0]) : null;
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async updateDisplayNameImpl(userId: string, displayName: string): Promise<User> {
    try {
      const profile = await this.getProfileByUserId(userId);
      if (!profile) throw new NotFoundError('User not found');
      const nextName = displayName.trim() || profile.email;
      const updated = await this.adminTablesDB.updateRow<UserProfileRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.usersProfile,
        rowId: profile.$id,
        data: { displayName: nextName },
      });
      return toUser(updated);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async setUserStatusImpl(userId: string, status: UserStatus): Promise<User> {
    try {
      const profile = await this.getProfileByUserId(userId);
      if (!profile) throw new NotFoundError('User not found');
      const updated = await this.adminTablesDB.updateRow<UserProfileRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.usersProfile,
        rowId: profile.$id,
        data: { status },
      });
      return toUser(updated);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async setUserRoleImpl(userId: string, role: UserRole): Promise<User> {
    try {
      const profile = await this.getProfileByUserId(userId);
      if (!profile) throw new NotFoundError('User not found');
      const updated = await this.adminTablesDB.updateRow<UserProfileRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.usersProfile,
        rowId: profile.$id,
        data: { role },
      });
      return toUser(updated);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async createWorkspaceImpl(input: CreateWorkspaceInput): Promise<Workspace> {
    try {
      const externalRef = input.externalRef?.trim() || null;
      if (externalRef) {
        const existingRef = await this.getWorkspaceByExternalRefImpl(externalRef);
        if (existingRef) {
          throw new ConflictError(
            'A workspace with this externalRef already exists',
            'EXTERNAL_REF_EXISTS',
          );
        }
      }
      const now = new Date().toISOString();
      const data: Omit<WorkspaceRow, keyof Models.Row> = {
        name: input.name.trim(),
        kind: input.kind,
        ownerUserId: input.ownerUserId,
        createdAt: now,
        ...(externalRef ? { externalRef } : {}),
      };
      const row = await this.adminTablesDB.createRow<WorkspaceRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.workspaces,
        rowId: ID.unique(),
        data,
      });
      await this.adminTablesDB.createRow<WorkspaceMemberRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.workspaceMembers,
        rowId: ID.unique(),
        data: {
          workspaceId: row.$id,
          userId: input.ownerUserId,
          role: 'owner',
          joinedAt: now,
        },
      });
      return toWorkspace(row);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async getWorkspaceByExternalRefImpl(externalRef: string): Promise<Workspace | null> {
    const norm = externalRef.trim();
    if (!norm) return null;
    try {
      const res = await this.adminTablesDB.listRows<WorkspaceRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.workspaces,
        queries: [Query.equal('externalRef', norm), Query.limit(1)],
      });
      return res.rows[0] ? toWorkspace(res.rows[0]) : null;
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async updateWorkspaceNameImpl(workspaceId: string, name: string): Promise<Workspace> {
    try {
      const existing = await this.getWorkspaceByIdImpl(workspaceId);
      if (!existing) throw new NotFoundError('Workspace not found');
      const updated = await this.adminTablesDB.updateRow<WorkspaceRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.workspaces,
        rowId: workspaceId,
        data: { name: name.trim() || existing.name },
      });
      return toWorkspace(updated);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async listWorkspacesForUserImpl(userId: string): Promise<Workspace[]> {
    try {
      const [ownedRes, membershipsRes] = await Promise.all([
        this.adminTablesDB.listRows<WorkspaceRow>({
          databaseId: this.config.databaseId,
          tableId: this.config.tables.workspaces,
          queries: [Query.equal('ownerUserId', userId), Query.limit(100)],
        }),
        this.adminTablesDB.listRows<WorkspaceMemberRow>({
          databaseId: this.config.databaseId,
          tableId: this.config.tables.workspaceMembers,
          queries: [Query.equal('userId', userId), Query.limit(100)],
        }),
      ]);

      const wsMap = new Map<string, Workspace>();
      for (const w of ownedRes.rows) wsMap.set(w.$id, toWorkspace(w));

      const missingIds = membershipsRes.rows
        .map((m) => m.workspaceId)
        .filter((id) => !wsMap.has(id));

      if (missingIds.length > 0) {
        const extra = await this.adminTablesDB.listRows<WorkspaceRow>({
          databaseId: this.config.databaseId,
          tableId: this.config.tables.workspaces,
          queries: [Query.equal('$id', missingIds), Query.limit(100)],
        });
        for (const w of extra.rows) wsMap.set(w.$id, toWorkspace(w));
      }

      return Array.from(wsMap.values());
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async getWorkspaceByIdImpl(workspaceId: string): Promise<Workspace | null> {
    try {
      const row = await this.adminTablesDB.getRow<WorkspaceRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.workspaces,
        rowId: workspaceId,
      });
      return toWorkspace(row);
    } catch (err) {
      if (isAppwriteNotFound(err)) return null;
      mapAppwriteError(err);
    }
  }

  private async listWorkspaceMembersImpl(workspaceId: string): Promise<WorkspaceMember[]> {
    try {
      const res = await this.adminTablesDB.listRows<WorkspaceMemberRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.workspaceMembers,
        queries: [Query.equal('workspaceId', workspaceId), Query.limit(100)],
      });
      return res.rows.map(toWorkspaceMember);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async getWorkspaceMemberRow(
    workspaceId: string,
    userId: string,
  ): Promise<WorkspaceMemberRow | null> {
    const res = await this.adminTablesDB.listRows<WorkspaceMemberRow>({
      databaseId: this.config.databaseId,
      tableId: this.config.tables.workspaceMembers,
      queries: [
        Query.equal('workspaceId', workspaceId),
        Query.equal('userId', userId),
        Query.limit(1),
      ],
    });
    return res.rows[0] ?? null;
  }

  private async getWorkspaceMemberImpl(
    workspaceId: string,
    userId: string,
  ): Promise<WorkspaceMember | null> {
    try {
      const row = await this.getWorkspaceMemberRow(workspaceId, userId);
      return row ? toWorkspaceMember(row) : null;
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async addWorkspaceMemberImpl(
    workspaceId: string,
    userId: string,
    role: WorkspaceRole,
  ): Promise<WorkspaceMember> {
    try {
      const existing = await this.getWorkspaceMemberRow(workspaceId, userId);
      if (existing) {
        const updated = await this.adminTablesDB.updateRow<WorkspaceMemberRow>({
          databaseId: this.config.databaseId,
          tableId: this.config.tables.workspaceMembers,
          rowId: existing.$id,
          data: { role },
        });
        return toWorkspaceMember(updated);
      }
      const created = await this.adminTablesDB.createRow<WorkspaceMemberRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.workspaceMembers,
        rowId: ID.unique(),
        data: {
          workspaceId,
          userId,
          role,
          joinedAt: new Date().toISOString(),
        },
      });
      return toWorkspaceMember(created);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async updateWorkspaceMemberRoleImpl(
    workspaceId: string,
    userId: string,
    role: WorkspaceRole,
  ): Promise<WorkspaceMember> {
    try {
      const existing = await this.getWorkspaceMemberRow(workspaceId, userId);
      if (!existing) throw new NotFoundError('Workspace member not found');
      const updated = await this.adminTablesDB.updateRow<WorkspaceMemberRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.workspaceMembers,
        rowId: existing.$id,
        data: { role },
      });
      return toWorkspaceMember(updated);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async removeWorkspaceMemberImpl(workspaceId: string, userId: string): Promise<void> {
    try {
      const existing = await this.getWorkspaceMemberRow(workspaceId, userId);
      if (!existing) return;
      await this.adminTablesDB.deleteRow({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.workspaceMembers,
        rowId: existing.$id,
      });
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async createProjectImpl(input: CreateProjectInput): Promise<Project> {
    try {
      const now = new Date().toISOString();
      const row = await this.adminTablesDB.createRow<ProjectRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.projects,
        rowId: ID.unique(),
        data: {
          workspaceId: input.workspaceId,
          name: input.name.trim(),
          description: input.description ?? '',
          createdBy: input.createdBy,
          createdAt: now,
          updatedAt: now,
        },
      });
      return toProject(row);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async listProjectsByWorkspaceImpl(workspaceId: string): Promise<Project[]> {
    try {
      const res = await this.adminTablesDB.listRows<ProjectRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.projects,
        queries: [Query.equal('workspaceId', workspaceId), Query.limit(100)],
      });
      return res.rows.map(toProject);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async getProjectByIdImpl(projectId: string): Promise<Project | null> {
    try {
      const row = await this.adminTablesDB.getRow<ProjectRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.projects,
        rowId: projectId,
      });
      return toProject(row);
    } catch (err) {
      if (isAppwriteNotFound(err)) return null;
      mapAppwriteError(err);
    }
  }

  private async updateProjectImpl(projectId: string, input: UpdateProjectInput): Promise<Project> {
    try {
      const data: Record<string, unknown> = { updatedAt: new Date().toISOString() };
      if (input.name !== undefined) data.name = input.name.trim();
      if (input.description !== undefined) data.description = input.description;
      const row = await this.adminTablesDB.updateRow<ProjectRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.projects,
        rowId: projectId,
        data,
      });
      return toProject(row);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async deleteProjectImpl(projectId: string): Promise<void> {
    try {
      const diagrams = await this.listDiagramsByProjectImpl(projectId);
      for (const d of diagrams) {
        await this.deleteDiagramImpl(d.id);
      }
      await this.adminTablesDB.deleteRow({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.projects,
        rowId: projectId,
      });
    } catch (err) {
      if (isAppwriteNotFound(err)) return;
      mapAppwriteError(err);
    }
  }

  private async createDiagramImpl(input: CreateDiagramInput): Promise<DiagramMetadata> {
    try {
      const now = new Date().toISOString();
      const diagramId = ID.unique();
      let sceneBlobId: string | null = null;

      if (input.initialSnapshot) {
        sceneBlobId = toAppwriteFileId(`sc_${diagramId}_${randomUUID().slice(0, 8)}`);
        await this.putBlobImpl({
          bucket: 'scenes',
          id: sceneBlobId,
          contentType: 'application/json',
          data: Buffer.from(JSON.stringify(input.initialSnapshot), 'utf8'),
        });
      }

      const row = await this.adminTablesDB.createRow<DiagramRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.diagrams,
        rowId: diagramId,
        data: {
          projectId: input.projectId,
          workspaceId: input.workspaceId,
          title: input.title.trim(),
          revision: 0,
          sceneBlobId,
          thumbnailBlobId: null,
          visibility: input.visibility ?? 'workspace',
          shareToken: null,
          createdBy: input.createdBy,
          updatedBy: input.createdBy,
          createdAt: now,
          updatedAt: now,
        },
      });
      return toDiagramMetadata(row);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async listDiagramsByProjectImpl(projectId: string): Promise<DiagramMetadata[]> {
    try {
      const res = await this.adminTablesDB.listRows<DiagramRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.diagrams,
        queries: [Query.equal('projectId', projectId), Query.limit(100)],
      });
      return res.rows.map(toDiagramMetadata);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async getDiagramMetadataImpl(diagramId: string): Promise<DiagramMetadata | null> {
    try {
      const row = await this.adminTablesDB.getRow<DiagramRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.diagrams,
        rowId: diagramId,
      });
      return toDiagramMetadata(row);
    } catch (err) {
      if (isAppwriteNotFound(err)) return null;
      mapAppwriteError(err);
    }
  }

  private async updateDiagramMetadataImpl(
    diagramId: string,
    input: UpdateDiagramMetadataInput,
  ): Promise<DiagramMetadata> {
    try {
      const data: Record<string, unknown> = {
        updatedBy: input.updatedBy,
        updatedAt: new Date().toISOString(),
      };
      if (input.title !== undefined) data.title = input.title.trim();
      if (input.visibility !== undefined) data.visibility = input.visibility;
      if (input.thumbnailBlobId !== undefined) data.thumbnailBlobId = input.thumbnailBlobId;
      const row = await this.adminTablesDB.updateRow<DiagramRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.diagrams,
        rowId: diagramId,
        data,
      });
      return toDiagramMetadata(row);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async saveSceneSnapshotImpl(input: SaveSceneSnapshotInput): Promise<DiagramMetadata> {
    try {
      const current = await this.getDiagramMetadataImpl(input.diagramId);
      if (!current) throw new NotFoundError('Diagram not found');
      if (current.revision !== input.expectedRevision) {
        throw new ConflictError(
          `Revision conflict: expected ${input.expectedRevision}, actual ${current.revision}`,
          'REVISION_CONFLICT',
        );
      }

      const nextRevision = current.revision + 1;
      const newBlobId = toAppwriteFileId(`sc_${input.diagramId}_r${nextRevision}_${randomUUID().slice(0, 4)}`);
      const oldBlobId = current.sceneBlobId;

      await this.putBlobImpl({
        bucket: 'scenes',
        id: newBlobId,
        contentType: 'application/json',
        data: Buffer.from(JSON.stringify(input.snapshot), 'utf8'),
      });

      const updated = await this.adminTablesDB.updateRow<DiagramRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.diagrams,
        rowId: input.diagramId,
        data: {
          revision: nextRevision,
          sceneBlobId: newBlobId,
          updatedBy: input.updatedBy,
          updatedAt: new Date().toISOString(),
        },
      });

      if (oldBlobId && oldBlobId !== newBlobId) {
        this.deleteBlobImpl('scenes', oldBlobId).catch(() => {});
      }

      return toDiagramMetadata(updated);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async getSceneSnapshotImpl(diagramId: string): Promise<SceneSnapshot | null> {
    try {
      const meta = await this.getDiagramMetadataImpl(diagramId);
      if (!meta) return null;
      if (!meta.sceneBlobId) return { elements: [], appState: {} };
      const blob = await this.getBlobImpl('scenes', meta.sceneBlobId);
      if (!blob) return { elements: [], appState: {} };
      return JSON.parse(Buffer.from(blob.data).toString('utf8')) as SceneSnapshot;
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async deleteDiagramImpl(diagramId: string): Promise<void> {
    try {
      const meta = await this.getDiagramMetadataImpl(diagramId);
      if (!meta) return;
      const grants = await this.listGrantsImpl(diagramId);
      for (const g of grants) {
        await this.removeGrantImpl(diagramId, g.userId);
      }
      await this.adminTablesDB.deleteRow({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.diagrams,
        rowId: diagramId,
      });
      if (meta.sceneBlobId) {
        this.deleteBlobImpl('scenes', meta.sceneBlobId).catch(() => {});
      }
      if (meta.thumbnailBlobId) {
        this.deleteBlobImpl('assets', meta.thumbnailBlobId).catch(() => {});
      }
    } catch (err) {
      if (isAppwriteNotFound(err)) return;
      mapAppwriteError(err);
    }
  }

  private async listGrantsImpl(diagramId: string): Promise<DiagramGrant[]> {
    try {
      const res = await this.adminTablesDB.listRows<DiagramGrantRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.diagramGrants,
        queries: [Query.equal('diagramId', diagramId), Query.limit(100)],
      });
      return res.rows.map(toGrant);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async getGrantRow(diagramId: string, userId: string): Promise<DiagramGrantRow | null> {
    const res = await this.adminTablesDB.listRows<DiagramGrantRow>({
      databaseId: this.config.databaseId,
      tableId: this.config.tables.diagramGrants,
      queries: [
        Query.equal('diagramId', diagramId),
        Query.equal('userId', userId),
        Query.limit(1),
      ],
    });
    return res.rows[0] ?? null;
  }

  private async upsertGrantImpl(
    diagramId: string,
    userId: string,
    permission: DiagramPermission,
    grantedBy: string,
  ): Promise<DiagramGrant> {
    try {
      const existing = await this.getGrantRow(diagramId, userId);
      if (existing) {
        const updated = await this.adminTablesDB.updateRow<DiagramGrantRow>({
          databaseId: this.config.databaseId,
          tableId: this.config.tables.diagramGrants,
          rowId: existing.$id,
          data: { permission, grantedBy },
        });
        return toGrant(updated);
      }
      const created = await this.adminTablesDB.createRow<DiagramGrantRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.diagramGrants,
        rowId: ID.unique(),
        data: {
          diagramId,
          userId,
          permission,
          grantedBy,
          createdAt: new Date().toISOString(),
        },
      });
      return toGrant(created);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async removeGrantImpl(diagramId: string, userId: string): Promise<void> {
    try {
      const existing = await this.getGrantRow(diagramId, userId);
      if (!existing) return;
      await this.adminTablesDB.deleteRow({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.diagramGrants,
        rowId: existing.$id,
      });
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async setShareTokenImpl(
    diagramId: string,
    shareToken: string | null,
    updatedBy: string,
  ): Promise<DiagramMetadata> {
    try {
      const row = await this.adminTablesDB.updateRow<DiagramRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.diagrams,
        rowId: diagramId,
        data: {
          shareToken,
          updatedBy,
          updatedAt: new Date().toISOString(),
        },
      });
      return toDiagramMetadata(row);
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async getByShareTokenImpl(shareToken: string): Promise<DiagramMetadata | null> {
    if (!shareToken) return null;
    try {
      const res = await this.adminTablesDB.listRows<DiagramRow>({
        databaseId: this.config.databaseId,
        tableId: this.config.tables.diagrams,
        queries: [Query.equal('shareToken', shareToken), Query.limit(1)],
      });
      return res.rows[0] ? toDiagramMetadata(res.rows[0]) : null;
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async getLibraryRow(scope: LibraryScope, scopeId: string): Promise<LibraryRow | null> {
    const res = await this.adminTablesDB.listRows<LibraryRow>({
      databaseId: this.config.databaseId,
      tableId: this.config.tables.libraries,
      queries: [
        Query.equal('scope', scope),
        Query.equal('scopeId', scopeId),
        Query.limit(1),
      ],
    });
    return res.rows[0] ?? null;
  }

  private async getLibraryImpl(scope: LibraryScope, scopeId: string): Promise<LibraryRecord> {
    try {
      const existing = await this.getLibraryRow(scope, scopeId);
      if (!existing) {
        return {
          scope,
          scopeId,
          items: [],
          revision: 0,
          updatedAt: new Date(0).toISOString(),
        };
      }
      const blob = await this.getBlobImpl('scenes', existing.blobId);
      const items = blob
        ? (JSON.parse(Buffer.from(blob.data).toString('utf8')) as unknown[])
        : [];
      return {
        scope: existing.scope,
        scopeId: existing.scopeId,
        items,
        revision: existing.revision,
        updatedAt: existing.updatedAt,
      };
    } catch (err) {
      mapAppwriteError(err);
    }
  }

  private async saveLibraryImpl(
    scope: LibraryScope,
    scopeId: string,
    items: unknown[],
  ): Promise<LibraryRecord> {
    try {
      const existing = await this.getLibraryRow(scope, scopeId);
      const nextRevision = existing ? existing.revision + 1 : 1;
      const newBlobId = toAppwriteFileId(`lib_${scope}_${scopeId}_r${nextRevision}`);
      const oldBlobId = existing?.blobId ?? null;

      await this.putBlobImpl({
        bucket: 'scenes',
        id: newBlobId,
        contentType: 'application/json',
        data: Buffer.from(JSON.stringify(items), 'utf8'),
      });

      const now = new Date().toISOString();
      if (existing) {
        await this.adminTablesDB.updateRow<LibraryRow>({
          databaseId: this.config.databaseId,
          tableId: this.config.tables.libraries,
          rowId: existing.$id,
          data: { blobId: newBlobId, revision: nextRevision, updatedAt: now },
        });
      } else {
        await this.adminTablesDB.createRow<LibraryRow>({
          databaseId: this.config.databaseId,
          tableId: this.config.tables.libraries,
          rowId: ID.unique(),
          data: { scope, scopeId, blobId: newBlobId, revision: nextRevision, updatedAt: now },
        });
      }

      if (oldBlobId && oldBlobId !== newBlobId) {
        this.deleteBlobImpl('scenes', oldBlobId).catch(() => {});
      }

      return {
        scope,
        scopeId,
        items: [...items],
        revision: nextRevision,
        updatedAt: now,
      };
    } catch (err) {
      mapAppwriteError(err);
    }
  }
}

export function createAppwriteAdapter(config: AppwriteAdapterConfig): AppwriteBackendAdapter {
  return new AppwriteBackendAdapter(config);
}
