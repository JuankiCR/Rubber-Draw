import type {
  DiagramGrant,
  DiagramMetadata,
  DiagramPermission,
  DiagramVisibility,
  EffectivePermission,
  LibraryRecord,
  Project,
  SceneSnapshot,
  User,
  UserRole,
  UserStatus,
  Workspace,
  WorkspaceKind,
  WorkspaceMember,
  WorkspaceRole,
} from '@rubber-draw/domain';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};

  if (!res.ok) {
    const errObj = data.error as { code?: string; message?: string } | undefined;
    throw new ApiError(
      res.status,
      errObj?.code ?? 'REQUEST_FAILED',
      errObj?.message ?? `Request failed with status ${res.status}`,
    );
  }

  return data as T;
}

export const authApi = {
  me: () => request<{ user: User | null; allowSelfSignup: boolean }>('/api/auth/me'),
  login: (email: string, password: string) =>
    request<{ user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (displayName: string, email: string, password: string) =>
    request<{ user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ displayName, email, password }),
    }),
  logout: () =>
    request<void>('/api/auth/logout', {
      method: 'POST',
      body: '{}',
    }),
};

export const adminApi = {
  listUsers: () => request<{ users: User[] }>('/api/admin/users'),
  createUser: (input: {
    displayName: string;
    email: string;
    password: string;
    role: UserRole;
    status?: UserStatus;
  }) =>
    request<{ user: User }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateUser: (userId: string, patch: { status?: UserStatus; role?: UserRole }) =>
    request<{ user: User }>(`/api/admin/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
};

export const workspaceApi = {
  list: () => request<{ workspaces: Workspace[] }>('/api/workspaces'),
  create: (name: string, kind: WorkspaceKind) =>
    request<{ workspace: Workspace }>('/api/workspaces', {
      method: 'POST',
      body: JSON.stringify({ name, kind }),
    }),
  listMembers: (workspaceId: string) =>
    request<{ members: WorkspaceMember[] }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/members`,
    ),
  addMember: (workspaceId: string, email: string, role: WorkspaceRole) =>
    request<{ member: WorkspaceMember }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/members`,
      {
        method: 'POST',
        body: JSON.stringify({ email, role }),
      },
    ),
  updateMemberRole: (workspaceId: string, userId: string, role: WorkspaceRole) =>
    request<{ member: WorkspaceMember }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      },
    ),
  removeMember: (workspaceId: string, userId: string) =>
    request<void>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`,
      { method: 'DELETE' },
    ),
};

export const projectApi = {
  list: (workspaceId: string) =>
    request<{ projects: Project[] }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/projects`,
    ),
  create: (workspaceId: string, name: string, description = '') =>
    request<{ project: Project }>(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/projects`,
      {
        method: 'POST',
        body: JSON.stringify({ name, description }),
      },
    ),
  delete: (projectId: string) =>
    request<void>(`/api/projects/${encodeURIComponent(projectId)}`, { method: 'DELETE' }),
};

export const diagramApi = {
  list: (projectId: string) =>
    request<{ diagrams: DiagramMetadata[] }>(
      `/api/projects/${encodeURIComponent(projectId)}/diagrams`,
    ),
  create: (projectId: string, title: string, visibility: DiagramVisibility = 'workspace') =>
    request<{ diagram: DiagramMetadata }>(
      `/api/projects/${encodeURIComponent(projectId)}/diagrams`,
      {
        method: 'POST',
        body: JSON.stringify({ title, visibility }),
      },
    ),
  get: (diagramId: string) =>
    request<{
      metadata: DiagramMetadata;
      snapshot: SceneSnapshot;
      permission: EffectivePermission;
    }>(`/api/diagrams/${encodeURIComponent(diagramId)}`),
  update: (
    diagramId: string,
    patch: { title?: string; visibility?: DiagramVisibility; thumbnailBlobId?: string | null },
  ) =>
    request<{ metadata: DiagramMetadata }>(
      `/api/diagrams/${encodeURIComponent(diagramId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      },
    ),
  saveSnapshot: (diagramId: string, expectedRevision: number, snapshot: SceneSnapshot) =>
    request<{ metadata: DiagramMetadata }>(
      `/api/diagrams/${encodeURIComponent(diagramId)}/snapshot`,
      {
        method: 'PUT',
        body: JSON.stringify({ expectedRevision, snapshot }),
      },
    ),
  delete: (diagramId: string) =>
    request<void>(`/api/diagrams/${encodeURIComponent(diagramId)}`, { method: 'DELETE' }),
  listGrants: (diagramId: string) =>
    request<{ grants: DiagramGrant[] }>(
      `/api/diagrams/${encodeURIComponent(diagramId)}/grants`,
    ),
  upsertGrant: (diagramId: string, email: string, permission: DiagramPermission) =>
    request<{ grant: DiagramGrant }>(
      `/api/diagrams/${encodeURIComponent(diagramId)}/grants`,
      {
        method: 'PUT',
        body: JSON.stringify({ email, permission }),
      },
    ),
  removeGrant: (diagramId: string, userId: string) =>
    request<void>(
      `/api/diagrams/${encodeURIComponent(diagramId)}/grants/${encodeURIComponent(userId)}`,
      { method: 'DELETE' },
    ),
  createShareLink: (diagramId: string) =>
    request<{ metadata: DiagramMetadata; shareToken: string }>(
      `/api/diagrams/${encodeURIComponent(diagramId)}/share`,
      { method: 'POST', body: '{}' },
    ),
  revokeShareLink: (diagramId: string) =>
    request<{ metadata: DiagramMetadata }>(
      `/api/diagrams/${encodeURIComponent(diagramId)}/share`,
      { method: 'DELETE' },
    ),
};

export const publicApi = {
  getSharedDiagram: (token: string) =>
    request<{
      metadata: { id: string; title: string; revision: number; updatedAt: string };
      snapshot: SceneSnapshot;
    }>(`/api/public/diagrams/${encodeURIComponent(token)}`),
  publicAssetUrl: (token: string, fileId: string) =>
    `/api/public/diagrams/${encodeURIComponent(token)}/assets/${encodeURIComponent(fileId)}`,
};

export const libraryApi = {
  getUserLibrary: () => request<{ library: LibraryRecord }>('/api/libraries/user'),
  saveUserLibrary: (items: unknown[]) =>
    request<{ library: LibraryRecord }>('/api/libraries/user', {
      method: 'PUT',
      body: JSON.stringify({ items }),
    }),
  getWorkspaceLibrary: (workspaceId: string) =>
    request<{ library: LibraryRecord }>(
      `/api/libraries/workspace/${encodeURIComponent(workspaceId)}`,
    ),
  saveWorkspaceLibrary: (workspaceId: string, items: unknown[]) =>
    request<{ library: LibraryRecord }>(
      `/api/libraries/workspace/${encodeURIComponent(workspaceId)}`,
      {
        method: 'PUT',
        body: JSON.stringify({ items }),
      },
    ),
};

function stripDataUrlPrefix(dataUrl: string): string {
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export const blobApi = {
  uploadAsset: (fileId: string, contentType: string, dataUrl: string) =>
    request<{ id: string; contentType: string; size: number }>(
      `/api/blobs/assets/${encodeURIComponent(fileId)}`,
      {
        method: 'PUT',
        body: JSON.stringify({
          contentType,
          dataBase64: stripDataUrlPrefix(dataUrl),
        }),
      },
    ),
  assetUrl: (fileId: string) => `/api/blobs/assets/${encodeURIComponent(fileId)}`,
  async fetchAssetAsDataUrl(url: string): Promise<{ dataURL: string; mimeType: string } | null> {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) return null;
    const blob = await res.blob();
    const mimeType = blob.type || 'application/octet-stream';
    const dataURL = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    return { dataURL, mimeType };
  },
};
