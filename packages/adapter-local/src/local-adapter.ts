import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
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
  type WorkspaceMember,
  type WorkspaceRepository,
  type WorkspaceRole,
} from '@rubber-draw/domain';

interface StoredUser extends User {
  passwordHash: string;
}

interface StoredSession {
  token: string;
  userId: string;
  expiresAt: string;
}

interface StoredLibrary {
  scope: LibraryScope;
  scopeId: string;
  blobId: string;
  revision: number;
  updatedAt: string;
}

interface StoredBlobMeta {
  id: string;
  bucket: BlobBucket;
  contentType: string;
  filename: string;
}

interface LocalDbState {
  users: StoredUser[];
  sessions: StoredSession[];
  workspaces: Workspace[];
  workspaceMembers: WorkspaceMember[];
  projects: Project[];
  diagrams: DiagramMetadata[];
  diagramGrants: DiagramGrant[];
  libraries: StoredLibrary[];
  blobs: StoredBlobMeta[];
}

function emptyState(): LocalDbState {
  return {
    users: [],
    sessions: [],
    workspaces: [],
    workspaceMembers: [],
    projects: [],
    diagrams: [],
    diagramGrants: [],
    libraries: [],
    blobs: [],
  };
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = scryptSync(password, salt, 64);
  const stored = Buffer.from(keyHex, 'hex');
  if (derived.length !== stored.length) return false;
  return timingSafeEqual(derived, stored);
}

function toPublicUser(user: StoredUser): User {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    externalRef: user.externalRef ?? null,
    createdAt: user.createdAt,
  };
}

function safeBlobFilename(rawId: string): string {
  if (/^[a-zA-Z0-9._-]{1,64}$/.test(rawId) && !rawId.includes('..')) {
    return rawId;
  }
  return `h_${createHash('sha256').update(rawId).digest('hex')}`;
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

export class LocalBackendAdapter implements BackendAdapter {
  readonly providerName = 'local';
  readonly auth: AuthPort;
  readonly adminUsers: AdminUserPort;
  readonly workspaces: WorkspaceRepository;
  readonly projects: ProjectRepository;
  readonly diagrams: DiagramRepository;
  readonly libraries: LibraryRepository;
  readonly blobs: BlobStoragePort;

  private readonly dataDir: string;
  private readonly dbPath: string;
  private readonly blobsDir: string;
  private lock: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.dbPath = join(dataDir, 'db.json');
    this.blobsDir = join(dataDir, 'blobs');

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
      listUsers: () => this.withState(async (s) => s.users.map(toPublicUser)),
      getUserByEmail: (email) =>
        this.withState(async (s) => {
          const norm = normalizeEmail(email);
          const found = s.users.find((u) => u.email === norm);
          return found ? toPublicUser(found) : null;
        }),
      getUserByExternalRef: (externalRef) =>
        this.withState(async (s) => {
          const norm = externalRef.trim();
          if (!norm) return null;
          const found = s.users.find((u) => u.externalRef === norm);
          return found ? toPublicUser(found) : null;
        }),
      updateDisplayName: (userId, displayName) => this.updateDisplayNameImpl(userId, displayName),
      setUserStatus: (userId, status) => this.setUserStatusImpl(userId, status),
      setUserRole: (userId, role) => this.setUserRoleImpl(userId, role),
    };

    this.workspaces = {
      create: (input) => this.createWorkspaceImpl(input),
      listForUser: (userId) => this.listWorkspacesForUserImpl(userId),
      getById: (workspaceId) =>
        this.withState(async (s) => {
          const found = s.workspaces.find((w) => w.id === workspaceId);
          return found ? { ...found, externalRef: found.externalRef ?? null } : null;
        }),
      getByExternalRef: (externalRef) =>
        this.withState(async (s) => {
          const norm = externalRef.trim();
          if (!norm) return null;
          const found = s.workspaces.find((w) => w.externalRef === norm);
          return found ? { ...found, externalRef: found.externalRef ?? null } : null;
        }),
      updateName: (workspaceId, name) => this.updateWorkspaceNameImpl(workspaceId, name),
      listMembers: (workspaceId) =>
        this.withState(async (s) =>
          s.workspaceMembers
            .filter((m) => m.workspaceId === workspaceId)
            .map((m) => ({ ...m })),
        ),
      getMember: (workspaceId, userId) =>
        this.withState(async (s) => {
          const found = s.workspaceMembers.find(
            (m) => m.workspaceId === workspaceId && m.userId === userId,
          );
          return found ? { ...found } : null;
        }),
      addMember: (workspaceId, userId, role) =>
        this.addMemberImpl(workspaceId, userId, role),
      updateMemberRole: (workspaceId, userId, role) =>
        this.updateMemberRoleImpl(workspaceId, userId, role),
      removeMember: (workspaceId, userId) =>
        this.removeMemberImpl(workspaceId, userId),
    };

    this.projects = {
      create: (input) => this.createProjectImpl(input),
      listByWorkspace: (workspaceId) =>
        this.withState(async (s) =>
          s.projects
            .filter((p) => p.workspaceId === workspaceId)
            .map((p) => ({ ...p })),
        ),
      getById: (projectId) =>
        this.withState(async (s) => {
          const found = s.projects.find((p) => p.id === projectId);
          return found ? { ...found } : null;
        }),
      update: (projectId, input) => this.updateProjectImpl(projectId, input),
      delete: (projectId) => this.deleteProjectImpl(projectId),
    };

    this.diagrams = {
      create: (input) => this.createDiagramImpl(input),
      listByProject: (projectId) =>
        this.withState(async (s) =>
          s.diagrams
            .filter((d) => d.projectId === projectId)
            .map((d) => ({ ...d })),
        ),
      getMetadata: (diagramId) =>
        this.withState(async (s) => {
          const found = s.diagrams.find((d) => d.id === diagramId);
          return found ? { ...found } : null;
        }),
      updateMetadata: (diagramId, input) =>
        this.updateDiagramMetadataImpl(diagramId, input),
      saveSceneSnapshot: (input) => this.saveSceneSnapshotImpl(input),
      getSceneSnapshot: (diagramId) => this.getSceneSnapshotImpl(diagramId),
      delete: (diagramId) => this.deleteDiagramImpl(diagramId),
      listGrants: (diagramId) =>
        this.withState(async (s) =>
          s.diagramGrants
            .filter((g) => g.diagramId === diagramId)
            .map((g) => ({ ...g })),
        ),
      upsertGrant: (diagramId, userId, permission, grantedBy) =>
        this.upsertGrantImpl(diagramId, userId, permission, grantedBy),
      removeGrant: (diagramId, userId) => this.removeGrantImpl(diagramId, userId),
      setShareToken: (diagramId, shareToken, updatedBy) =>
        this.setShareTokenImpl(diagramId, shareToken, updatedBy),
      getByShareToken: (shareToken) =>
        this.withState(async (s) => {
          if (!shareToken) return null;
          const found = s.diagrams.find((d) => d.shareToken === shareToken);
          return found ? { ...found } : null;
        }),
    };

    this.libraries = {
      getLibrary: (scope, scopeId) => this.getLibraryImpl(scope, scopeId),
      saveLibrary: (scope, scopeId, items) => this.saveLibraryImpl(scope, scopeId, items),
    };
  }

  async healthcheck(): Promise<boolean> {
    await mkdir(this.dataDir, { recursive: true });
    return true;
  }

  private async runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const prev = this.lock;
    this.lock = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private async readStateUnlocked(): Promise<LocalDbState> {
    if (!existsSync(this.dbPath)) {
      return emptyState();
    }
    const raw = await readFile(this.dbPath, 'utf8');
    return JSON.parse(raw) as LocalDbState;
  }

  private async writeStateUnlocked(state: LocalDbState): Promise<void> {
    await mkdir(dirname(this.dbPath), { recursive: true });
    const tmpPath = `${this.dbPath}.${randomUUID()}.tmp`;
    await writeFile(tmpPath, JSON.stringify(state, null, 2), 'utf8');
    await rename(tmpPath, this.dbPath);
  }

  private withState<T>(fn: (state: LocalDbState) => Promise<T>): Promise<T> {
    return this.runExclusive(async () => {
      const state = await this.readStateUnlocked();
      return fn(state);
    });
  }

  private mutateState<T>(fn: (state: LocalDbState) => Promise<T>): Promise<T> {
    return this.runExclusive(async () => {
      const state = await this.readStateUnlocked();
      const result = await fn(state);
      await this.writeStateUnlocked(state);
      return result;
    });
  }

  private blobFilePath(bucket: BlobBucket, filename: string): string {
    return join(this.blobsDir, bucket, filename);
  }

  private async writeBlobUnlocked(state: LocalDbState, input: PutBlobInput): Promise<BlobRecord> {
    const filename = safeBlobFilename(input.id);
    const filePath = this.blobFilePath(input.bucket, filename);
    await mkdir(dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.${randomUUID()}.tmp`;
    await writeFile(tmpPath, input.data);
    await rename(tmpPath, filePath);

    const existingIdx = state.blobs.findIndex(
      (b) => b.bucket === input.bucket && b.id === input.id,
    );
    const meta: StoredBlobMeta = {
      id: input.id,
      bucket: input.bucket,
      contentType: input.contentType,
      filename,
    };
    if (existingIdx >= 0) {
      state.blobs[existingIdx] = meta;
    } else {
      state.blobs.push(meta);
    }

    return {
      id: input.id,
      bucket: input.bucket,
      contentType: input.contentType,
      data: new Uint8Array(input.data),
    };
  }

  private async readBlobUnlocked(
    state: LocalDbState,
    bucket: BlobBucket,
    id: string,
  ): Promise<BlobRecord | null> {
    const meta = state.blobs.find((b) => b.bucket === bucket && b.id === id);
    if (!meta) return null;
    const filePath = this.blobFilePath(bucket, meta.filename);
    if (!existsSync(filePath)) return null;
    const buf = await readFile(filePath);
    return {
      id: meta.id,
      bucket: meta.bucket,
      contentType: meta.contentType,
      data: new Uint8Array(buf),
    };
  }

  private async removeBlobUnlocked(
    state: LocalDbState,
    bucket: BlobBucket,
    id: string,
  ): Promise<void> {
    const idx = state.blobs.findIndex((b) => b.bucket === bucket && b.id === id);
    if (idx < 0) return;
    const meta = state.blobs[idx]!;
    state.blobs.splice(idx, 1);
    const filePath = this.blobFilePath(bucket, meta.filename);
    await rm(filePath, { force: true });
  }

  private putBlobImpl(input: PutBlobInput): Promise<BlobRecord> {
    return this.mutateState((s) => this.writeBlobUnlocked(s, input));
  }

  private getBlobImpl(bucket: BlobBucket, id: string): Promise<BlobRecord | null> {
    return this.withState((s) => this.readBlobUnlocked(s, bucket, id));
  }

  private deleteBlobImpl(bucket: BlobBucket, id: string): Promise<void> {
    return this.mutateState((s) => this.removeBlobUnlocked(s, bucket, id));
  }

  private registerImpl(input: RegisterInput): Promise<User> {
    const email = normalizeEmail(input.email);
    if (!email || !input.password || input.password.length < 8) {
      return Promise.reject(
        new ValidationError('Valid email and password (min 8 chars) are required'),
      );
    }
    return this.mutateState(async (s) => {
      if (s.users.some((u) => u.email === email)) {
        throw new ConflictError('A user with this email already exists', 'EMAIL_EXISTS');
      }
      const externalRef = input.externalRef?.trim() || null;
      if (externalRef && s.users.some((u) => u.externalRef === externalRef)) {
        throw new ConflictError(
          'A user with this externalRef already exists',
          'EXTERNAL_REF_EXISTS',
        );
      }
      const user: StoredUser = {
        id: randomUUID(),
        email,
        displayName: input.displayName.trim() || email,
        role: input.initialRole ?? 'member',
        status: input.initialStatus ?? 'pending',
        externalRef,
        createdAt: new Date().toISOString(),
        passwordHash: hashPassword(input.password),
      };
      s.users.push(user);
      return toPublicUser(user);
    });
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

  private loginImpl(input: LoginInput): Promise<AuthSession> {
    const email = normalizeEmail(input.email);
    return this.mutateState(async (s) => {
      const user = s.users.find((u) => u.email === email);
      if (!user || !verifyPassword(input.password, user.passwordHash)) {
        throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
      }
      const token = randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
      s.sessions.push({ token, userId: user.id, expiresAt });
      return {
        token,
        user: toPublicUser(user),
        expiresAt,
      };
    });
  }

  private createSessionForUserImpl(userId: string): Promise<AuthSession> {
    return this.mutateState(async (s) => {
      const user = s.users.find((u) => u.id === userId);
      if (!user) throw new NotFoundError('User not found');
      const token = randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
      s.sessions.push({ token, userId: user.id, expiresAt });
      return {
        token,
        user: toPublicUser(user),
        expiresAt,
      };
    });
  }

  private updateDisplayNameImpl(userId: string, displayName: string): Promise<User> {
    return this.mutateState(async (s) => {
      const user = s.users.find((u) => u.id === userId);
      if (!user) throw new NotFoundError('User not found');
      user.displayName = displayName.trim() || user.email;
      return toPublicUser(user);
    });
  }

  private logoutImpl(token: string): Promise<void> {
    return this.mutateState(async (s) => {
      s.sessions = s.sessions.filter((sess) => sess.token !== token);
    });
  }

  private getSessionUserImpl(token: string): Promise<User | null> {
    if (!token) return Promise.resolve(null);
    return this.withState(async (s) => {
      const session = s.sessions.find((sess) => sess.token === token);
      if (!session) return null;
      if (Date.parse(session.expiresAt) <= Date.now()) return null;
      const user = s.users.find((u) => u.id === session.userId);
      return user ? toPublicUser(user) : null;
    });
  }

  private setUserStatusImpl(userId: string, status: UserStatus): Promise<User> {
    return this.mutateState(async (s) => {
      const user = s.users.find((u) => u.id === userId);
      if (!user) throw new NotFoundError('User not found');
      user.status = status;
      return toPublicUser(user);
    });
  }

  private setUserRoleImpl(userId: string, role: UserRole): Promise<User> {
    return this.mutateState(async (s) => {
      const user = s.users.find((u) => u.id === userId);
      if (!user) throw new NotFoundError('User not found');
      user.role = role;
      return toPublicUser(user);
    });
  }

  private createWorkspaceImpl(input: CreateWorkspaceInput): Promise<Workspace> {
    return this.mutateState(async (s) => {
      const externalRef = input.externalRef?.trim() || null;
      if (externalRef && s.workspaces.some((w) => w.externalRef === externalRef)) {
        throw new ConflictError(
          'A workspace with this externalRef already exists',
          'EXTERNAL_REF_EXISTS',
        );
      }
      const now = new Date().toISOString();
      const ws: Workspace = {
        id: randomUUID(),
        name: input.name.trim(),
        kind: input.kind,
        ownerUserId: input.ownerUserId,
        externalRef,
        createdAt: now,
      };
      s.workspaces.push(ws);
      s.workspaceMembers.push({
        workspaceId: ws.id,
        userId: input.ownerUserId,
        role: 'owner',
        joinedAt: now,
      });
      return { ...ws };
    });
  }

  private updateWorkspaceNameImpl(workspaceId: string, name: string): Promise<Workspace> {
    return this.mutateState(async (s) => {
      const ws = s.workspaces.find((w) => w.id === workspaceId);
      if (!ws) throw new NotFoundError('Workspace not found');
      ws.name = name.trim() || ws.name;
      return { ...ws, externalRef: ws.externalRef ?? null };
    });
  }

  private listWorkspacesForUserImpl(userId: string): Promise<Workspace[]> {
    return this.withState(async (s) => {
      const memberIds = new Set(
        s.workspaceMembers
          .filter((m) => m.userId === userId)
          .map((m) => m.workspaceId),
      );
      return s.workspaces
        .filter((w) => w.ownerUserId === userId || memberIds.has(w.id))
        .map((w) => ({ ...w, externalRef: w.externalRef ?? null }));
    });
  }

  private addMemberImpl(
    workspaceId: string,
    userId: string,
    role: WorkspaceRole,
  ): Promise<WorkspaceMember> {
    return this.mutateState(async (s) => {
      const ws = s.workspaces.find((w) => w.id === workspaceId);
      if (!ws) throw new NotFoundError('Workspace not found');
      const existing = s.workspaceMembers.find(
        (m) => m.workspaceId === workspaceId && m.userId === userId,
      );
      if (existing) {
        existing.role = role;
        return { ...existing };
      }
      const member: WorkspaceMember = {
        workspaceId,
        userId,
        role,
        joinedAt: new Date().toISOString(),
      };
      s.workspaceMembers.push(member);
      return { ...member };
    });
  }

  private updateMemberRoleImpl(
    workspaceId: string,
    userId: string,
    role: WorkspaceRole,
  ): Promise<WorkspaceMember> {
    return this.mutateState(async (s) => {
      const existing = s.workspaceMembers.find(
        (m) => m.workspaceId === workspaceId && m.userId === userId,
      );
      if (!existing) throw new NotFoundError('Workspace member not found');
      existing.role = role;
      return { ...existing };
    });
  }

  private removeMemberImpl(workspaceId: string, userId: string): Promise<void> {
    return this.mutateState(async (s) => {
      s.workspaceMembers = s.workspaceMembers.filter(
        (m) => !(m.workspaceId === workspaceId && m.userId === userId),
      );
    });
  }

  private createProjectImpl(input: CreateProjectInput): Promise<Project> {
    return this.mutateState(async (s) => {
      const now = new Date().toISOString();
      const project: Project = {
        id: randomUUID(),
        workspaceId: input.workspaceId,
        name: input.name.trim(),
        description: input.description ?? '',
        createdBy: input.createdBy,
        createdAt: now,
        updatedAt: now,
      };
      s.projects.push(project);
      return { ...project };
    });
  }

  private updateProjectImpl(projectId: string, input: UpdateProjectInput): Promise<Project> {
    return this.mutateState(async (s) => {
      const project = s.projects.find((p) => p.id === projectId);
      if (!project) throw new NotFoundError('Project not found');
      if (input.name !== undefined) project.name = input.name.trim();
      if (input.description !== undefined) project.description = input.description;
      project.updatedAt = new Date().toISOString();
      return { ...project };
    });
  }

  private deleteProjectImpl(projectId: string): Promise<void> {
    return this.mutateState(async (s) => {
      s.projects = s.projects.filter((p) => p.id !== projectId);
      const removedDiagrams = s.diagrams.filter((d) => d.projectId === projectId);
      const removedIds = new Set(removedDiagrams.map((d) => d.id));
      for (const d of removedDiagrams) {
        if (d.sceneBlobId) {
          await this.removeBlobUnlocked(s, 'scenes', d.sceneBlobId);
        }
        if (d.thumbnailBlobId) {
          await this.removeBlobUnlocked(s, 'assets', d.thumbnailBlobId);
        }
      }
      s.diagrams = s.diagrams.filter((d) => d.projectId !== projectId);
      s.diagramGrants = s.diagramGrants.filter((g) => !removedIds.has(g.diagramId));
    });
  }

  private createDiagramImpl(input: CreateDiagramInput): Promise<DiagramMetadata> {
    return this.mutateState(async (s) => {
      const now = new Date().toISOString();
      const id = randomUUID();
      let sceneBlobId: string | null = null;
      if (input.initialSnapshot) {
        sceneBlobId = `scene_${id}_r0`;
        await this.writeBlobUnlocked(s, {
          bucket: 'scenes',
          id: sceneBlobId,
          contentType: 'application/json',
          data: Buffer.from(JSON.stringify(input.initialSnapshot), 'utf8'),
        });
      }

      const diagram: DiagramMetadata = {
        id,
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
      };
      s.diagrams.push(diagram);
      return { ...diagram };
    });
  }

  private updateDiagramMetadataImpl(
    diagramId: string,
    input: UpdateDiagramMetadataInput,
  ): Promise<DiagramMetadata> {
    return this.mutateState(async (s) => {
      const diagram = s.diagrams.find((d) => d.id === diagramId);
      if (!diagram) throw new NotFoundError('Diagram not found');
      if (input.title !== undefined) diagram.title = input.title.trim();
      if (input.visibility !== undefined) diagram.visibility = input.visibility;
      if (input.thumbnailBlobId !== undefined) diagram.thumbnailBlobId = input.thumbnailBlobId;
      diagram.updatedBy = input.updatedBy;
      diagram.updatedAt = new Date().toISOString();
      return { ...diagram };
    });
  }

  private saveSceneSnapshotImpl(input: SaveSceneSnapshotInput): Promise<DiagramMetadata> {
    return this.mutateState(async (s) => {
      const diagram = s.diagrams.find((d) => d.id === input.diagramId);
      if (!diagram) throw new NotFoundError('Diagram not found');
      if (diagram.revision !== input.expectedRevision) {
        throw new ConflictError(
          `Revision conflict: expected ${input.expectedRevision}, actual ${diagram.revision}`,
          'REVISION_CONFLICT',
        );
      }

      const nextRevision = diagram.revision + 1;
      const newBlobId = `scene_${diagram.id}_r${nextRevision}`;
      const oldBlobId = diagram.sceneBlobId;

      await this.writeBlobUnlocked(s, {
        bucket: 'scenes',
        id: newBlobId,
        contentType: 'application/json',
        data: Buffer.from(JSON.stringify(input.snapshot), 'utf8'),
      });

      diagram.revision = nextRevision;
      diagram.sceneBlobId = newBlobId;
      diagram.updatedBy = input.updatedBy;
      diagram.updatedAt = new Date().toISOString();

      if (oldBlobId && oldBlobId !== newBlobId) {
        await this.removeBlobUnlocked(s, 'scenes', oldBlobId);
      }

      return { ...diagram };
    });
  }

  private getSceneSnapshotImpl(diagramId: string): Promise<SceneSnapshot | null> {
    return this.withState(async (s) => {
      const diagram = s.diagrams.find((d) => d.id === diagramId);
      if (!diagram) return null;
      if (!diagram.sceneBlobId) {
        return { elements: [], appState: {} };
      }
      const blob = await this.readBlobUnlocked(s, 'scenes', diagram.sceneBlobId);
      if (!blob) {
        return { elements: [], appState: {} };
      }
      return JSON.parse(Buffer.from(blob.data).toString('utf8')) as SceneSnapshot;
    });
  }

  private deleteDiagramImpl(diagramId: string): Promise<void> {
    return this.mutateState(async (s) => {
      const diagram = s.diagrams.find((d) => d.id === diagramId);
      if (!diagram) return;
      if (diagram.sceneBlobId) {
        await this.removeBlobUnlocked(s, 'scenes', diagram.sceneBlobId);
      }
      if (diagram.thumbnailBlobId) {
        await this.removeBlobUnlocked(s, 'assets', diagram.thumbnailBlobId);
      }
      s.diagrams = s.diagrams.filter((d) => d.id !== diagramId);
      s.diagramGrants = s.diagramGrants.filter((g) => g.diagramId !== diagramId);
    });
  }

  private upsertGrantImpl(
    diagramId: string,
    userId: string,
    permission: DiagramPermission,
    grantedBy: string,
  ): Promise<DiagramGrant> {
    return this.mutateState(async (s) => {
      const diagram = s.diagrams.find((d) => d.id === diagramId);
      if (!diagram) throw new NotFoundError('Diagram not found');
      const existing = s.diagramGrants.find(
        (g) => g.diagramId === diagramId && g.userId === userId,
      );
      if (existing) {
        existing.permission = permission;
        existing.grantedBy = grantedBy;
        return { ...existing };
      }
      const grant: DiagramGrant = {
        diagramId,
        userId,
        permission,
        grantedBy,
        createdAt: new Date().toISOString(),
      };
      s.diagramGrants.push(grant);
      return { ...grant };
    });
  }

  private removeGrantImpl(diagramId: string, userId: string): Promise<void> {
    return this.mutateState(async (s) => {
      s.diagramGrants = s.diagramGrants.filter(
        (g) => !(g.diagramId === diagramId && g.userId === userId),
      );
    });
  }

  private setShareTokenImpl(
    diagramId: string,
    shareToken: string | null,
    updatedBy: string,
  ): Promise<DiagramMetadata> {
    return this.mutateState(async (s) => {
      const diagram = s.diagrams.find((d) => d.id === diagramId);
      if (!diagram) throw new NotFoundError('Diagram not found');
      diagram.shareToken = shareToken;
      diagram.updatedBy = updatedBy;
      diagram.updatedAt = new Date().toISOString();
      return { ...diagram };
    });
  }

  private getLibraryImpl(scope: LibraryScope, scopeId: string): Promise<LibraryRecord> {
    return this.withState(async (s) => {
      const existing = s.libraries.find(
        (l) => l.scope === scope && l.scopeId === scopeId,
      );
      if (!existing) {
        return {
          scope,
          scopeId,
          items: [],
          revision: 0,
          updatedAt: new Date(0).toISOString(),
        };
      }
      const blob = await this.readBlobUnlocked(s, 'scenes', existing.blobId);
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
    });
  }

  private saveLibraryImpl(
    scope: LibraryScope,
    scopeId: string,
    items: unknown[],
  ): Promise<LibraryRecord> {
    return this.mutateState(async (s) => {
      const existing = s.libraries.find(
        (l) => l.scope === scope && l.scopeId === scopeId,
      );
      const nextRevision = existing ? existing.revision + 1 : 1;
      const newBlobId = `lib_${scope}_${scopeId}_r${nextRevision}`;
      const oldBlobId = existing?.blobId ?? null;

      await this.writeBlobUnlocked(s, {
        bucket: 'scenes',
        id: newBlobId,
        contentType: 'application/json',
        data: Buffer.from(JSON.stringify(items), 'utf8'),
      });

      const now = new Date().toISOString();
      if (existing) {
        existing.blobId = newBlobId;
        existing.revision = nextRevision;
        existing.updatedAt = now;
      } else {
        s.libraries.push({
          scope,
          scopeId,
          blobId: newBlobId,
          revision: nextRevision,
          updatedAt: now,
        });
      }

      if (oldBlobId && oldBlobId !== newBlobId) {
        await this.removeBlobUnlocked(s, 'scenes', oldBlobId);
      }

      return {
        scope,
        scopeId,
        items: [...items],
        revision: nextRevision,
        updatedAt: now,
      };
    });
  }
}

export function createLocalAdapter(dataDir: string): LocalBackendAdapter {
  return new LocalBackendAdapter(dataDir);
}
