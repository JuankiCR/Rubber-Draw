import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  assertUserActive,
  evaluateDiagramPermission,
  evaluateWorkspacePermission,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  type BackendAdapter,
  type DiagramMetadata,
  type EffectivePermission,
  type User,
  type Workspace,
} from '@rubber-draw/domain';
import type { ServerConfig } from './config.js';

export const SESSION_COOKIE_NAME = 'rubberdraw_session';

export function getSessionToken(req: FastifyRequest): string | null {
  const token = req.cookies[SESSION_COOKIE_NAME];
  return typeof token === 'string' && token.length > 0 ? token : null;
}

export async function getOptionalUser(
  req: FastifyRequest,
  adapter: BackendAdapter,
): Promise<User | null> {
  const token = getSessionToken(req);
  if (!token) return null;
  return adapter.auth.getSessionUser(token);
}

export async function requireAuthenticatedUser(
  req: FastifyRequest,
  adapter: BackendAdapter,
): Promise<User> {
  const user = await getOptionalUser(req, adapter);
  if (!user) {
    throw new UnauthorizedError('Authentication required');
  }
  return user;
}

export async function requireActiveUser(
  req: FastifyRequest,
  adapter: BackendAdapter,
): Promise<User> {
  const user = await requireAuthenticatedUser(req, adapter);
  assertUserActive(user);
  return user;
}

export async function requireAdminUser(
  req: FastifyRequest,
  adapter: BackendAdapter,
): Promise<User> {
  const user = await requireActiveUser(req, adapter);
  if (user.role !== 'admin') {
    throw new ForbiddenError('Administrator privileges required', 'ADMIN_REQUIRED');
  }
  return user;
}

export function setSessionCookie(
  reply: FastifyReply,
  token: string,
  expiresAt: string,
  config: ServerConfig,
): void {
  const expires = new Date(expiresAt);
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
    expires: Number.isNaN(expires.getTime()) ? undefined : expires,
  });
}

export function clearSessionCookie(reply: FastifyReply, config: ServerConfig): void {
  reply.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
  });
}

export async function resolveWorkspaceAccess(
  adapter: BackendAdapter,
  workspaceId: string,
  user: User,
): Promise<{ workspace: Workspace; permission: EffectivePermission }> {
  const workspace = await adapter.workspaces.getById(workspaceId);
  if (!workspace) {
    throw new NotFoundError('Workspace not found');
  }
  const member = await adapter.workspaces.getMember(workspace.id, user.id);
  const permission = evaluateWorkspacePermission({ user, workspace, member });
  return { workspace, permission };
}

export async function resolveDiagramAccess(
  adapter: BackendAdapter,
  diagramId: string,
  user: User | null,
  shareToken?: string | null,
): Promise<{
  diagram: DiagramMetadata;
  workspace: Workspace;
  permission: EffectivePermission;
}> {
  const diagram = await adapter.diagrams.getMetadata(diagramId);
  if (!diagram) {
    throw new NotFoundError('Diagram not found');
  }
  const workspace = await adapter.workspaces.getById(diagram.workspaceId);
  if (!workspace) {
    throw new NotFoundError('Workspace not found');
  }
  const workspaceMember = user
    ? await adapter.workspaces.getMember(workspace.id, user.id)
    : null;
  const grant = user
    ? (await adapter.diagrams.listGrants(diagram.id)).find((g) => g.userId === user.id) ?? null
    : null;

  const permission = evaluateDiagramPermission({
    user,
    workspace,
    workspaceMember,
    diagram,
    grant,
    shareToken,
  });

  return { diagram, workspace, permission };
}

export async function enrichWithUserIdentity<T extends { userId: string }>(
  adapter: BackendAdapter,
  items: T[],
): Promise<Array<T & { displayName?: string; email?: string }>> {
  if (items.length === 0) return [];
  const users = await adapter.adminUsers.listUsers();
  const byId = new Map(users.map((u) => [u.id, u]));
  return items.map((item) => {
    const profile = byId.get(item.userId);
    return profile
      ? { ...item, displayName: profile.displayName, email: profile.email }
      : { ...item };
  });
}

export async function enrichOneWithUserIdentity<T extends { userId: string }>(
  adapter: BackendAdapter,
  item: T,
): Promise<T & { displayName?: string; email?: string }> {
  const [enriched] = await enrichWithUserIdentity(adapter, [item]);
  return enriched ?? { ...item };
}
