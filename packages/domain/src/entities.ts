export type UserRole = 'admin' | 'member';
export type UserStatus = 'pending' | 'active' | 'disabled';

export interface User {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  externalRef?: string | null;
  createdAt: string;
}

export interface AuthSession {
  token: string;
  user: User;
  expiresAt: string;
}

export type WorkspaceKind = 'personal' | 'organization';
export type WorkspaceRole = 'owner' | 'editor' | 'viewer';

export interface Workspace {
  id: string;
  name: string;
  kind: WorkspaceKind;
  ownerUserId: string;
  externalRef?: string | null;
  createdAt: string;
}

export interface WorkspaceMember {
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  joinedAt: string;
  displayName?: string;
  email?: string;
}

export interface Project {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type DiagramVisibility = 'private' | 'workspace' | 'public_link';
export type DiagramPermission = 'read' | 'write';
export type EffectivePermission = 'none' | 'read' | 'write' | 'manage';

export interface DiagramMetadata {
  id: string;
  projectId: string;
  workspaceId: string;
  title: string;
  revision: number;
  sceneBlobId: string | null;
  thumbnailBlobId: string | null;
  visibility: DiagramVisibility;
  shareToken: string | null;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface DiagramGrant {
  diagramId: string;
  userId: string;
  permission: DiagramPermission;
  grantedBy: string;
  createdAt: string;
  displayName?: string;
  email?: string;
}

export interface ExcalidrawElementLike {
  id: string;
  version: number;
  versionNonce: number;
  isDeleted?: boolean;
  [key: string]: unknown;
}

export interface SceneSnapshot {
  elements: ExcalidrawElementLike[];
  appState: Record<string, unknown>;
}

export type LibraryScope = 'user' | 'workspace';

export interface LibraryRecord {
  scope: LibraryScope;
  scopeId: string;
  items: unknown[];
  revision: number;
  updatedAt: string;
}

export type BlobBucket = 'scenes' | 'assets';

export interface BlobRecord {
  id: string;
  bucket: BlobBucket;
  contentType: string;
  data: Uint8Array;
}
