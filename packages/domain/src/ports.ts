import type {
  AuthSession,
  BlobBucket,
  BlobRecord,
  DiagramGrant,
  DiagramMetadata,
  DiagramPermission,
  DiagramVisibility,
  LibraryRecord,
  LibraryScope,
  Project,
  SceneSnapshot,
  User,
  UserRole,
  UserStatus,
  Workspace,
  WorkspaceKind,
  WorkspaceMember,
  WorkspaceRole,
} from './entities.js';

export interface RegisterInput {
  email: string;
  password: string;
  displayName: string;
  initialStatus?: UserStatus;
  initialRole?: UserRole;
  externalRef?: string | null;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface AuthPort {
  register(input: RegisterInput): Promise<User>;
  login(input: LoginInput): Promise<AuthSession>;
  createSessionForUser(userId: string): Promise<AuthSession>;
  logout(sessionToken: string): Promise<void>;
  getSessionUser(sessionToken: string): Promise<User | null>;
}

export interface CreateAdminUserInput {
  email: string;
  password: string;
  displayName: string;
  role?: UserRole;
  status?: UserStatus;
  externalRef?: string | null;
}

export interface AdminUserPort {
  createUser(input: CreateAdminUserInput): Promise<User>;
  listUsers(): Promise<User[]>;
  getUserByEmail(email: string): Promise<User | null>;
  getUserByExternalRef(externalRef: string): Promise<User | null>;
  updateDisplayName(userId: string, displayName: string): Promise<User>;
  setUserStatus(userId: string, status: UserStatus): Promise<User>;
  setUserRole(userId: string, role: UserRole): Promise<User>;
}

export interface CreateWorkspaceInput {
  name: string;
  kind: WorkspaceKind;
  ownerUserId: string;
  externalRef?: string | null;
}

export interface WorkspaceRepository {
  create(input: CreateWorkspaceInput): Promise<Workspace>;
  listForUser(userId: string): Promise<Workspace[]>;
  getById(workspaceId: string): Promise<Workspace | null>;
  getByExternalRef(externalRef: string): Promise<Workspace | null>;
  updateName(workspaceId: string, name: string): Promise<Workspace>;
  listMembers(workspaceId: string): Promise<WorkspaceMember[]>;
  getMember(workspaceId: string, userId: string): Promise<WorkspaceMember | null>;
  addMember(workspaceId: string, userId: string, role: WorkspaceRole): Promise<WorkspaceMember>;
  updateMemberRole(workspaceId: string, userId: string, role: WorkspaceRole): Promise<WorkspaceMember>;
  removeMember(workspaceId: string, userId: string): Promise<void>;
}

export interface CreateProjectInput {
  workspaceId: string;
  name: string;
  description?: string;
  createdBy: string;
}

export interface UpdateProjectInput {
  name?: string;
  description?: string;
}

export interface ProjectRepository {
  create(input: CreateProjectInput): Promise<Project>;
  listByWorkspace(workspaceId: string): Promise<Project[]>;
  getById(projectId: string): Promise<Project | null>;
  update(projectId: string, input: UpdateProjectInput): Promise<Project>;
  delete(projectId: string): Promise<void>;
}

export interface CreateDiagramInput {
  projectId: string;
  workspaceId: string;
  title: string;
  visibility?: DiagramVisibility;
  createdBy: string;
  initialSnapshot?: SceneSnapshot;
}

export interface UpdateDiagramMetadataInput {
  title?: string;
  visibility?: DiagramVisibility;
  thumbnailBlobId?: string | null;
  updatedBy: string;
}

export interface SaveSceneSnapshotInput {
  diagramId: string;
  expectedRevision: number;
  snapshot: SceneSnapshot;
  updatedBy: string;
}

export interface DiagramRepository {
  create(input: CreateDiagramInput): Promise<DiagramMetadata>;
  listByProject(projectId: string): Promise<DiagramMetadata[]>;
  getMetadata(diagramId: string): Promise<DiagramMetadata | null>;
  updateMetadata(diagramId: string, input: UpdateDiagramMetadataInput): Promise<DiagramMetadata>;
  saveSceneSnapshot(input: SaveSceneSnapshotInput): Promise<DiagramMetadata>;
  getSceneSnapshot(diagramId: string): Promise<SceneSnapshot | null>;
  delete(diagramId: string): Promise<void>;
  listGrants(diagramId: string): Promise<DiagramGrant[]>;
  upsertGrant(
    diagramId: string,
    userId: string,
    permission: DiagramPermission,
    grantedBy: string,
  ): Promise<DiagramGrant>;
  removeGrant(diagramId: string, userId: string): Promise<void>;
  setShareToken(diagramId: string, shareToken: string | null, updatedBy: string): Promise<DiagramMetadata>;
  getByShareToken(shareToken: string): Promise<DiagramMetadata | null>;
}

export interface LibraryRepository {
  getLibrary(scope: LibraryScope, scopeId: string): Promise<LibraryRecord>;
  saveLibrary(scope: LibraryScope, scopeId: string, items: unknown[]): Promise<LibraryRecord>;
}

export interface PutBlobInput {
  bucket: BlobBucket;
  id: string;
  contentType: string;
  data: Uint8Array;
}

export interface BlobStoragePort {
  putBlob(input: PutBlobInput): Promise<BlobRecord>;
  getBlob(bucket: BlobBucket, id: string): Promise<BlobRecord | null>;
  deleteBlob(bucket: BlobBucket, id: string): Promise<void>;
}

export interface BackendAdapter {
  readonly providerName: string;
  readonly auth: AuthPort;
  readonly adminUsers: AdminUserPort;
  readonly workspaces: WorkspaceRepository;
  readonly projects: ProjectRepository;
  readonly diagrams: DiagramRepository;
  readonly libraries: LibraryRepository;
  readonly blobs: BlobStoragePort;
  healthcheck(): Promise<boolean>;
  close?(): Promise<void>;
}
