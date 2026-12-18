import type {
  DiagramGrant,
  DiagramMetadata,
  EffectivePermission,
  User,
  Workspace,
  WorkspaceMember,
} from './entities.js';
import { ForbiddenError } from './errors.js';

const PERMISSION_RANK: Record<EffectivePermission, number> = {
  none: 0,
  read: 1,
  write: 2,
  manage: 3,
};

function higherPermission(
  a: EffectivePermission,
  b: EffectivePermission,
): EffectivePermission {
  return PERMISSION_RANK[a] >= PERMISSION_RANK[b] ? a : b;
}

export function assertUserActive(user: User): void {
  if (user.status === 'pending') {
    throw new ForbiddenError('Account is pending administrator approval', 'USER_PENDING');
  }
  if (user.status === 'disabled') {
    throw new ForbiddenError('Account is disabled', 'USER_DISABLED');
  }
}

export interface EvaluateWorkspacePermissionInput {
  user: User | null;
  workspace: Workspace;
  member: WorkspaceMember | null;
}

export function evaluateWorkspacePermission({
  user,
  workspace,
  member,
}: EvaluateWorkspacePermissionInput): EffectivePermission {
  if (!user || user.status !== 'active') {
    return 'none';
  }
  if (user.role === 'admin' || workspace.ownerUserId === user.id) {
    return 'manage';
  }
  if (!member || member.workspaceId !== workspace.id || member.userId !== user.id) {
    return 'none';
  }
  switch (member.role) {
    case 'owner':
      return 'manage';
    case 'editor':
      return 'write';
    case 'viewer':
      return 'read';
  }
}

export interface EvaluateDiagramPermissionInput {
  user: User | null;
  workspace: Workspace;
  workspaceMember: WorkspaceMember | null;
  diagram: DiagramMetadata;
  grant: DiagramGrant | null;
  shareToken?: string | null;
}

export function evaluateDiagramPermission({
  user,
  workspace,
  workspaceMember,
  diagram,
  grant,
  shareToken,
}: EvaluateDiagramPermissionInput): EffectivePermission {
  const hasValidShareToken =
    diagram.shareToken !== null &&
    typeof shareToken === 'string' &&
    shareToken.length > 0 &&
    shareToken === diagram.shareToken;

  if (!user) {
    return hasValidShareToken ? 'read' : 'none';
  }

  if (user.status !== 'active') {
    return 'none';
  }

  if (
    user.role === 'admin' ||
    diagram.createdBy === user.id ||
    workspace.ownerUserId === user.id ||
    (workspaceMember &&
      workspaceMember.workspaceId === workspace.id &&
      workspaceMember.userId === user.id &&
      workspaceMember.role === 'owner')
  ) {
    return 'manage';
  }

  const grantPerm: EffectivePermission =
    grant && grant.diagramId === diagram.id && grant.userId === user.id
      ? grant.permission === 'write'
        ? 'write'
        : 'read'
      : 'none';

  const sharePerm: EffectivePermission = hasValidShareToken ? 'read' : 'none';

  if (diagram.visibility === 'private') {
    return higherPermission(grantPerm, sharePerm);
  }

  const wsPerm: EffectivePermission =
    workspaceMember &&
    workspaceMember.workspaceId === workspace.id &&
    workspaceMember.userId === user.id
      ? workspaceMember.role === 'editor'
        ? 'write'
        : 'read'
      : 'none';

  return higherPermission(higherPermission(grantPerm, wsPerm), sharePerm);
}

export function canRead(permission: EffectivePermission): boolean {
  return PERMISSION_RANK[permission] >= PERMISSION_RANK.read;
}

export function canWrite(permission: EffectivePermission): boolean {
  return PERMISSION_RANK[permission] >= PERMISSION_RANK.write;
}

export function canManage(permission: EffectivePermission): boolean {
  return PERMISSION_RANK[permission] >= PERMISSION_RANK.manage;
}
