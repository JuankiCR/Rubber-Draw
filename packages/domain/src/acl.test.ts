import { describe, expect, it } from 'vitest';
import {
  assertUserActive,
  canManage,
  canRead,
  canWrite,
  evaluateDiagramPermission,
  evaluateWorkspacePermission,
  ForbiddenError,
  type DiagramGrant,
  type DiagramMetadata,
  type User,
  type Workspace,
  type WorkspaceMember,
} from './index.js';

const now = '2026-12-18T00:00:00.000Z';

const admin: User = {
  id: 'u-admin',
  email: 'admin@org.test',
  displayName: 'Admin',
  role: 'admin',
  status: 'active',
  createdAt: now,
};

const owner: User = {
  id: 'u-owner',
  email: 'owner@org.test',
  displayName: 'Owner',
  role: 'member',
  status: 'active',
  createdAt: now,
};

const editor: User = {
  id: 'u-editor',
  email: 'editor@org.test',
  displayName: 'Editor',
  role: 'member',
  status: 'active',
  createdAt: now,
};

const viewer: User = {
  id: 'u-viewer',
  email: 'viewer@org.test',
  displayName: 'Viewer',
  role: 'member',
  status: 'active',
  createdAt: now,
};

const outsider: User = {
  id: 'u-outsider',
  email: 'outsider@org.test',
  displayName: 'Outsider',
  role: 'member',
  status: 'active',
  createdAt: now,
};

const pendingUser: User = {
  id: 'u-pending',
  email: 'pending@org.test',
  displayName: 'Pending',
  role: 'member',
  status: 'pending',
  createdAt: now,
};

const disabledUser: User = {
  id: 'u-disabled',
  email: 'disabled@org.test',
  displayName: 'Disabled',
  role: 'member',
  status: 'disabled',
  createdAt: now,
};

const orgWorkspace: Workspace = {
  id: 'ws-org',
  name: 'Org',
  kind: 'organization',
  ownerUserId: owner.id,
  createdAt: now,
};

const memberOf = (userId: string, role: WorkspaceMember['role']): WorkspaceMember => ({
  workspaceId: orgWorkspace.id,
  userId,
  role,
  joinedAt: now,
});

const baseDiagram: DiagramMetadata = {
  id: 'diag-1',
  projectId: 'proj-1',
  workspaceId: orgWorkspace.id,
  title: 'Architecture',
  revision: 0,
  sceneBlobId: null,
  thumbnailBlobId: null,
  visibility: 'workspace',
  shareToken: null,
  createdBy: owner.id,
  updatedBy: owner.id,
  createdAt: now,
  updatedAt: now,
};

describe('ACL evaluation', () => {
  it('assertUserActive rejects pending and disabled users', () => {
    expect(() => assertUserActive(owner)).not.toThrow();
    expect(() => assertUserActive(pendingUser)).toThrow(ForbiddenError);
    expect(() => assertUserActive(disabledUser)).toThrow(ForbiddenError);
  });

  it('evaluates workspace permissions accurately', () => {
    expect(evaluateWorkspacePermission({ user: admin, workspace: orgWorkspace, member: null })).toBe('manage');
    expect(evaluateWorkspacePermission({ user: owner, workspace: orgWorkspace, member: null })).toBe('manage');
    expect(evaluateWorkspacePermission({ user: editor, workspace: orgWorkspace, member: memberOf(editor.id, 'editor') })).toBe('write');
    expect(evaluateWorkspacePermission({ user: viewer, workspace: orgWorkspace, member: memberOf(viewer.id, 'viewer') })).toBe('read');
    expect(evaluateWorkspacePermission({ user: outsider, workspace: orgWorkspace, member: null })).toBe('none');
    expect(evaluateWorkspacePermission({ user: pendingUser, workspace: orgWorkspace, member: memberOf(pendingUser.id, 'editor') })).toBe('none');
    expect(evaluateWorkspacePermission({ user: disabledUser, workspace: orgWorkspace, member: memberOf(disabledUser.id, 'owner') })).toBe('none');
  });

  it('isolates private diagrams inside an organization workspace', () => {
    const privateDiagram: DiagramMetadata = { ...baseDiagram, visibility: 'private' };

    expect(evaluateDiagramPermission({ user: admin, workspace: orgWorkspace, workspaceMember: null, diagram: privateDiagram, grant: null })).toBe('manage');
    expect(evaluateDiagramPermission({ user: owner, workspace: orgWorkspace, workspaceMember: null, diagram: privateDiagram, grant: null })).toBe('manage');
    expect(evaluateDiagramPermission({ user: editor, workspace: orgWorkspace, workspaceMember: memberOf(editor.id, 'editor'), diagram: privateDiagram, grant: null })).toBe('none');
    expect(evaluateDiagramPermission({ user: viewer, workspace: orgWorkspace, workspaceMember: memberOf(viewer.id, 'viewer'), diagram: privateDiagram, grant: null })).toBe('none');

    const writeGrant: DiagramGrant = {
      diagramId: privateDiagram.id,
      userId: viewer.id,
      permission: 'write',
      grantedBy: owner.id,
      createdAt: now,
    };
    expect(evaluateDiagramPermission({ user: viewer, workspace: orgWorkspace, workspaceMember: memberOf(viewer.id, 'viewer'), diagram: privateDiagram, grant: writeGrant })).toBe('write');
  });

  it('elevates a workspace viewer via explicit diagram write grant', () => {
    const grant: DiagramGrant = {
      diagramId: baseDiagram.id,
      userId: viewer.id,
      permission: 'write',
      grantedBy: owner.id,
      createdAt: now,
    };
    const perm = evaluateDiagramPermission({
      user: viewer,
      workspace: orgWorkspace,
      workspaceMember: memberOf(viewer.id, 'viewer'),
      diagram: baseDiagram,
      grant,
    });
    expect(perm).toBe('write');
    expect(canRead(perm)).toBe(true);
    expect(canWrite(perm)).toBe(true);
    expect(canManage(perm)).toBe(false);
  });

  it('handles public read-only shareToken (valid, invalid, revoked)', () => {
    const shared: DiagramMetadata = {
      ...baseDiagram,
      visibility: 'public_link',
      shareToken: 'tok_secret_123',
    };

    expect(evaluateDiagramPermission({ user: null, workspace: orgWorkspace, workspaceMember: null, diagram: shared, grant: null, shareToken: 'tok_secret_123' })).toBe('read');
    expect(evaluateDiagramPermission({ user: null, workspace: orgWorkspace, workspaceMember: null, diagram: shared, grant: null, shareToken: 'wrong' })).toBe('none');
    expect(evaluateDiagramPermission({ user: null, workspace: orgWorkspace, workspaceMember: null, diagram: { ...shared, shareToken: null }, grant: null, shareToken: 'tok_secret_123' })).toBe('none');
    expect(evaluateDiagramPermission({ user: outsider, workspace: orgWorkspace, workspaceMember: null, diagram: shared, grant: null, shareToken: 'tok_secret_123' })).toBe('read');
    expect(evaluateDiagramPermission({ user: pendingUser, workspace: orgWorkspace, workspaceMember: null, diagram: shared, grant: null, shareToken: 'tok_secret_123' })).toBe('none');
  });
});
