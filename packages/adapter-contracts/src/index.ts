import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  type BackendAdapter,
} from '@rubber-draw/domain';

export interface ContractTestContext {
  adapter: BackendAdapter;
  cleanup: () => Promise<void>;
}

export function runBackendAdapterContractTests(
  suiteName: string,
  createContext: () => Promise<ContractTestContext>,
): void {
  describe(`${suiteName} — BackendAdapter Contract`, () => {
    let ctx: ContractTestContext;

    beforeEach(async () => {
      ctx = await createContext();
    });

    afterEach(async () => {
      await ctx.adapter.close?.();
      await ctx.cleanup();
    });

    it('healthcheck returns true', async () => {
      expect(await ctx.adapter.healthcheck()).toBe(true);
    });

    it('AuthPort: register, duplicate check, login, getSessionUser, logout', async () => {
      const pending = await ctx.adapter.auth.register({
        email: 'alice@example.com',
        password: 'strong-password-1',
        displayName: 'Alice',
      });
      expect(pending.status).toBe('pending');
      expect(pending.role).toBe('member');

      await expect(
        ctx.adapter.auth.register({
          email: 'alice@example.com',
          password: 'strong-password-2',
          displayName: 'Alice Dup',
        }),
      ).rejects.toBeInstanceOf(ConflictError);

      await expect(
        ctx.adapter.auth.login({
          email: 'alice@example.com',
          password: 'wrong-password',
        }),
      ).rejects.toBeInstanceOf(UnauthorizedError);

      const session = await ctx.adapter.auth.login({
        email: 'alice@example.com',
        password: 'strong-password-1',
      });
      expect(session.token.length).toBeGreaterThan(10);
      expect(session.user.id).toBe(pending.id);

      const loaded = await ctx.adapter.auth.getSessionUser(session.token);
      expect(loaded?.id).toBe(pending.id);
      expect(loaded?.status).toBe('pending');

      await ctx.adapter.adminUsers.setUserStatus(pending.id, 'active');
      const afterApprove = await ctx.adapter.auth.getSessionUser(session.token);
      expect(afterApprove?.status).toBe('active');

      await ctx.adapter.auth.logout(session.token);
      expect(await ctx.adapter.auth.getSessionUser(session.token)).toBeNull();
    });

    it('AdminUserPort: createUser, listUsers, setUserStatus, setUserRole, missing user', async () => {
      const created = await ctx.adapter.adminUsers.createUser({
        email: 'bob@example.com',
        password: 'strong-password-1',
        displayName: 'Bob',
        role: 'member',
        status: 'active',
      });
      expect(created.status).toBe('active');
      expect(created.role).toBe('member');

      const found = await ctx.adapter.adminUsers.getUserByEmail('bob@example.com');
      expect(found?.id).toBe(created.id);

      const all = await ctx.adapter.adminUsers.listUsers();
      expect(all.some((u) => u.id === created.id)).toBe(true);

      const promoted = await ctx.adapter.adminUsers.setUserRole(created.id, 'admin');
      expect(promoted.role).toBe('admin');

      const disabled = await ctx.adapter.adminUsers.setUserStatus(created.id, 'disabled');
      expect(disabled.status).toBe('disabled');

      await expect(
        ctx.adapter.adminUsers.setUserStatus('non-existent-user', 'active'),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('WorkspaceRepository: create, listForUser, membership CRUD', async () => {
      const owner = await ctx.adapter.adminUsers.createUser({
        email: 'owner@example.com',
        password: 'strong-password-1',
        displayName: 'Owner',
        status: 'active',
      });
      const member = await ctx.adapter.adminUsers.createUser({
        email: 'member@example.com',
        password: 'strong-password-1',
        displayName: 'Member',
        status: 'active',
      });

      const ws = await ctx.adapter.workspaces.create({
        name: 'Team Org',
        kind: 'organization',
        ownerUserId: owner.id,
      });

      expect((await ctx.adapter.workspaces.getById(ws.id))?.name).toBe('Team Org');
      expect((await ctx.adapter.workspaces.listForUser(owner.id)).map((w) => w.id)).toContain(ws.id);
      expect((await ctx.adapter.workspaces.listForUser(member.id)).map((w) => w.id)).not.toContain(ws.id);

      await ctx.adapter.workspaces.addMember(ws.id, member.id, 'viewer');
      expect((await ctx.adapter.workspaces.getMember(ws.id, member.id))?.role).toBe('viewer');
      expect((await ctx.adapter.workspaces.listForUser(member.id)).map((w) => w.id)).toContain(ws.id);

      const updated = await ctx.adapter.workspaces.updateMemberRole(ws.id, member.id, 'editor');
      expect(updated.role).toBe('editor');

      const members = await ctx.adapter.workspaces.listMembers(ws.id);
      expect(members.some((m) => m.userId === member.id && m.role === 'editor')).toBe(true);

      await ctx.adapter.workspaces.removeMember(ws.id, member.id);
      expect(await ctx.adapter.workspaces.getMember(ws.id, member.id)).toBeNull();
    });

    it('ProjectRepository: CRUD lifecycle', async () => {
      const owner = await ctx.adapter.adminUsers.createUser({
        email: 'powner@example.com',
        password: 'strong-password-1',
        displayName: 'Project Owner',
        status: 'active',
      });
      const ws = await ctx.adapter.workspaces.create({
        name: 'Personal',
        kind: 'personal',
        ownerUserId: owner.id,
      });

      const proj = await ctx.adapter.projects.create({
        workspaceId: ws.id,
        name: 'Alpha',
        description: 'Initial',
        createdBy: owner.id,
      });
      expect((await ctx.adapter.projects.listByWorkspace(ws.id)).map((p) => p.id)).toContain(proj.id);

      const updated = await ctx.adapter.projects.update(proj.id, {
        name: 'Alpha v2',
        description: 'Updated',
      });
      expect(updated.name).toBe('Alpha v2');
      expect(updated.description).toBe('Updated');

      await ctx.adapter.projects.delete(proj.id);
      expect(await ctx.adapter.projects.getById(proj.id)).toBeNull();
    });

    it('DiagramRepository: metadata, optimistic revision snapshots, grants, shareToken, delete', async () => {
      const owner = await ctx.adapter.adminUsers.createUser({
        email: 'downer@example.com',
        password: 'strong-password-1',
        displayName: 'Diagram Owner',
        status: 'active',
      });
      const guest = await ctx.adapter.adminUsers.createUser({
        email: 'dguest@example.com',
        password: 'strong-password-1',
        displayName: 'Diagram Guest',
        status: 'active',
      });
      const ws = await ctx.adapter.workspaces.create({
        name: 'Main',
        kind: 'organization',
        ownerUserId: owner.id,
      });
      const proj = await ctx.adapter.projects.create({
        workspaceId: ws.id,
        name: 'Docs',
        createdBy: owner.id,
      });

      const diagram = await ctx.adapter.diagrams.create({
        projectId: proj.id,
        workspaceId: ws.id,
        title: 'System Design',
        visibility: 'private',
        createdBy: owner.id,
        initialSnapshot: {
          elements: [{ id: 'rect-1', version: 1, versionNonce: 11 }],
          appState: { viewBackgroundColor: '#ffffff' },
        },
      });
      expect(diagram.revision).toBe(0);

      const list = await ctx.adapter.diagrams.listByProject(proj.id);
      expect(list).toHaveLength(1);
      expect('elements' in list[0]!).toBe(false);

      const saved1 = await ctx.adapter.diagrams.saveSceneSnapshot({
        diagramId: diagram.id,
        expectedRevision: 0,
        snapshot: {
          elements: [{ id: 'rect-1', version: 2, versionNonce: 22 }],
          appState: { viewBackgroundColor: '#f8fafc' },
        },
        updatedBy: owner.id,
      });
      expect(saved1.revision).toBe(1);

      // Stale revision must throw ConflictError and not clobber data
      await expect(
        ctx.adapter.diagrams.saveSceneSnapshot({
          diagramId: diagram.id,
          expectedRevision: 0,
          snapshot: {
            elements: [{ id: 'clobber', version: 99, versionNonce: 1 }],
            appState: {},
          },
          updatedBy: owner.id,
        }),
      ).rejects.toBeInstanceOf(ConflictError);

      const snapshot = await ctx.adapter.diagrams.getSceneSnapshot(diagram.id);
      expect(snapshot?.elements[0]?.id).toBe('rect-1');
      expect(snapshot?.elements[0]?.version).toBe(2);

      // Grants
      await ctx.adapter.diagrams.upsertGrant(diagram.id, guest.id, 'read', owner.id);
      expect(await ctx.adapter.diagrams.listGrants(diagram.id)).toHaveLength(1);
      await ctx.adapter.diagrams.upsertGrant(diagram.id, guest.id, 'write', owner.id);
      const grants = await ctx.adapter.diagrams.listGrants(diagram.id);
      expect(grants).toHaveLength(1);
      expect(grants[0]?.permission).toBe('write');
      await ctx.adapter.diagrams.removeGrant(diagram.id, guest.id);
      expect(await ctx.adapter.diagrams.listGrants(diagram.id)).toHaveLength(0);

      // Share token
      const token = 'share_tok_abc123';
      const shared = await ctx.adapter.diagrams.setShareToken(diagram.id, token, owner.id);
      expect(shared.shareToken).toBe(token);
      expect((await ctx.adapter.diagrams.getByShareToken(token))?.id).toBe(diagram.id);
      await ctx.adapter.diagrams.setShareToken(diagram.id, null, owner.id);
      expect(await ctx.adapter.diagrams.getByShareToken(token)).toBeNull();

      await ctx.adapter.diagrams.delete(diagram.id);
      expect(await ctx.adapter.diagrams.getMetadata(diagram.id)).toBeNull();
    });

    it('LibraryRepository: user and workspace scopes are isolated', async () => {
      const emptyUser = await ctx.adapter.libraries.getLibrary('user', 'u-1');
      expect(emptyUser.items).toEqual([]);
      expect(emptyUser.revision).toBe(0);

      const savedUser = await ctx.adapter.libraries.saveLibrary('user', 'u-1', [
        { id: 'lib-1', elements: [] },
      ]);
      expect(savedUser.revision).toBe(1);

      const emptyWs = await ctx.adapter.libraries.getLibrary('workspace', 'u-1');
      expect(emptyWs.items).toEqual([]);

      const savedWs = await ctx.adapter.libraries.saveLibrary('workspace', 'ws-1', [
        { id: 'lib-ws', elements: [] },
      ]);
      expect(savedWs.items).toHaveLength(1);
      expect((await ctx.adapter.libraries.getLibrary('user', 'u-1')).items).toHaveLength(1);
    });

    it('BlobStoragePort: roundtrip, overwrite/dedup with 40-char Excalidraw fileId, delete', async () => {
      const sha1FileId = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4';
      const payload1 = new Uint8Array([1, 2, 3, 4, 5]);
      const payload2 = new Uint8Array([9, 8, 7]);

      await ctx.adapter.blobs.putBlob({
        bucket: 'assets',
        id: sha1FileId,
        contentType: 'application/octet-stream',
        data: payload1,
      });

      const fetched1 = await ctx.adapter.blobs.getBlob('assets', sha1FileId);
      expect(fetched1).not.toBeNull();
      expect(Array.from(fetched1!.data)).toEqual([1, 2, 3, 4, 5]);

      await ctx.adapter.blobs.putBlob({
        bucket: 'assets',
        id: sha1FileId,
        contentType: 'image/png',
        data: payload2,
      });
      const fetched2 = await ctx.adapter.blobs.getBlob('assets', sha1FileId);
      expect(Array.from(fetched2!.data)).toEqual([9, 8, 7]);

      await ctx.adapter.blobs.deleteBlob('assets', sha1FileId);
      expect(await ctx.adapter.blobs.getBlob('assets', sha1FileId)).toBeNull();
    });

    it('Integration support: externalRef lookup, createSessionForUser, updateDisplayName, workspace updateName', async () => {
      const ssoUser = await ctx.adapter.adminUsers.createUser({
        email: 'boffice.user1@sso.internal',
        password: 'random-strong-password-123',
        displayName: 'Initial Name',
        role: 'member',
        status: 'active',
        externalRef: 'boffice:user:u1',
      });
      expect(ssoUser.externalRef).toBe('boffice:user:u1');

      await expect(
        ctx.adapter.adminUsers.createUser({
          email: 'boffice.user1dup@sso.internal',
          password: 'random-strong-password-456',
          displayName: 'Dup',
          externalRef: 'boffice:user:u1',
        }),
      ).rejects.toBeInstanceOf(ConflictError);

      const foundUser = await ctx.adapter.adminUsers.getUserByExternalRef('boffice:user:u1');
      expect(foundUser?.id).toBe(ssoUser.id);
      expect(await ctx.adapter.adminUsers.getUserByExternalRef('boffice:user:missing')).toBeNull();

      const renamedUser = await ctx.adapter.adminUsers.updateDisplayName(ssoUser.id, 'Updated Name');
      expect(renamedUser.displayName).toBe('Updated Name');

      const ssoSession = await ctx.adapter.auth.createSessionForUser(ssoUser.id);
      expect(ssoSession.token.length).toBeGreaterThan(10);
      expect((await ctx.adapter.auth.getSessionUser(ssoSession.token))?.id).toBe(ssoUser.id);
      await ctx.adapter.auth.logout(ssoSession.token);
      expect(await ctx.adapter.auth.getSessionUser(ssoSession.token)).toBeNull();

      await expect(
        ctx.adapter.auth.createSessionForUser('non-existent-user-id'),
      ).rejects.toBeInstanceOf(NotFoundError);

      const ws = await ctx.adapter.workspaces.create({
        name: 'Project Alpha',
        kind: 'organization',
        ownerUserId: ssoUser.id,
        externalRef: 'boffice:project:p1',
      });
      expect(ws.externalRef).toBe('boffice:project:p1');

      await expect(
        ctx.adapter.workspaces.create({
          name: 'Project Alpha Dup',
          kind: 'organization',
          ownerUserId: ssoUser.id,
          externalRef: 'boffice:project:p1',
        }),
      ).rejects.toBeInstanceOf(ConflictError);

      const foundWs = await ctx.adapter.workspaces.getByExternalRef('boffice:project:p1');
      expect(foundWs?.id).toBe(ws.id);
      expect(await ctx.adapter.workspaces.getByExternalRef('boffice:project:missing')).toBeNull();

      const renamedWs = await ctx.adapter.workspaces.updateName(ws.id, 'Project Alpha Renamed');
      expect(renamedWs.name).toBe('Project Alpha Renamed');
    });
  });
}
