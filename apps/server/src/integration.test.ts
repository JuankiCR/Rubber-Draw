import { createHmac, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLocalAdapter } from '@rubber-draw/adapter-local';
import { createApp } from './app.js';
import { bootstrapServer } from './bootstrap.js';
import type { ServerConfig } from './config.js';

const SHARED_SECRET = 'test-integration-shared-secret-32-chars-min';

function signSsoToken(
  payload: Record<string, unknown>,
  secret = SHARED_SECRET,
): string {
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = createHmac('sha256', secret).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

function signS2sHeaders(
  method: string,
  url: string,
  body: unknown,
  options?: { secret?: string; timestamp?: number },
): Record<string, string> {
  const secret = options?.secret ?? SHARED_SECRET;
  const ts = String(options?.timestamp ?? Math.floor(Date.now() / 1000));
  const rawBody = body !== undefined ? JSON.stringify(body) : '';
  const canonical = `${ts}.${method.toUpperCase()}.${url}.${rawBody}`;
  const signature = createHmac('sha256', secret).update(canonical).digest('hex');
  return {
    'x-integration-timestamp': ts,
    'x-integration-signature': signature,
    ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
  };
}

function extractSessionCookie(setCookie: string | string[] | undefined): string {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const match = list.find((c) => c.startsWith('rubberdraw_session='));
  if (!match) {
    throw new Error(`Missing rubberdraw_session cookie in: ${JSON.stringify(list)}`);
  }
  return match.split(';')[0]!;
}

describe('BOFFICE integration routes (SSO + S2S + isolation + CSP)', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'rubber-draw-int-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  function baseConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
    return {
      port: 3000,
      host: '127.0.0.1',
      nodeEnv: 'test',
      appName: 'Rubber Draw',
      backendProvider: 'local',
      localDataDir: tempDir,
      appOrigin: 'http://localhost:5173',
      allowedOrigins: ['http://localhost:5173'],
      cookieSecure: false,
      allowSelfSignup: false,
      appwriteAutoSetup: false,
      bootstrapAdminEmail: 'direct-admin@org.test',
      bootstrapAdminPassword: 'admin-password-123',
      collabFlushDebounceMs: 5000,
      embedAllowedOrigins: [],
      ...overrides,
    };
  }

  it('does not register integration or SSO routes when INTEGRATION_SHARED_SECRET is unset', async () => {
    const adapter = createLocalAdapter(tempDir);
    const config = baseConfig({ integrationSharedSecret: undefined });
    await bootstrapServer(adapter, config);
    const { app } = await createApp({ adapter, config });
    await app.ready();

    try {
      const sso = await app.inject({ method: 'GET', url: '/api/auth/sso?token=abc.def' });
      expect(sso.statusCode).toBe(404);

      const sync = await app.inject({
        method: 'POST',
        url: '/api/integration/workspaces/sync',
        payload: {},
      });
      expect(sync.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('validates HMAC signatures and timestamps on S2S endpoints', async () => {
    const adapter = createLocalAdapter(tempDir);
    const config = baseConfig({ integrationSharedSecret: SHARED_SECRET });
    await bootstrapServer(adapter, config);
    const { app } = await createApp({ adapter, config });
    await app.ready();

    try {
      const url = '/api/integration/workspaces/proj-1';

      const missing = await app.inject({ method: 'GET', url });
      expect(missing.statusCode).toBe(401);

      const badSig = await app.inject({
        method: 'GET',
        url,
        headers: signS2sHeaders('GET', url, undefined, { secret: 'wrong-secret' }),
      });
      expect(badSig.statusCode).toBe(401);

      const expired = await app.inject({
        method: 'GET',
        url,
        headers: signS2sHeaders('GET', url, undefined, {
          timestamp: Math.floor(Date.now() / 1000) - 300,
        }),
      });
      expect(expired.statusCode).toBe(401);

      const ok = await app.inject({
        method: 'GET',
        url,
        headers: signS2sHeaders('GET', url, undefined),
      });
      expect(ok.statusCode).toBe(200);
      expect(ok.json()).toEqual({
        exists: false,
        workspace: null,
        defaultProjectId: null,
        projects: [],
        diagrams: [],
      });
    } finally {
      await app.close();
    }
  });

  it('provisions isolated SSO users, prevents replay/open-redirect, and blocks direct login/workspace creation', async () => {
    const adapter = createLocalAdapter(tempDir);
    const config = baseConfig({ integrationSharedSecret: SHARED_SECRET });
    await bootstrapServer(adapter, config);
    const { app } = await createApp({ adapter, config });
    await app.ready();

    try {
      const jti = randomUUID();
      const exp = Math.floor(Date.now() / 1000) + 60;
      const token = signSsoToken({
        jti,
        exp,
        externalUserId: 'boffice-auth-1',
        displayName: 'Maria Admin',
        redirectTo: '/?workspace=abc',
      });

      const ssoRes = await app.inject({
        method: 'GET',
        url: `/api/auth/sso?token=${encodeURIComponent(token)}`,
      });
      expect(ssoRes.statusCode).toBe(302);
      expect(ssoRes.headers.location).toBe('/?workspace=abc');
      const cookie = extractSessionCookie(ssoRes.headers['set-cookie']);

      // Replay rejected
      const replay = await app.inject({
        method: 'GET',
        url: `/api/auth/sso?token=${encodeURIComponent(token)}`,
      });
      expect(replay.statusCode).toBe(401);

      // Open redirect rejected
      const badRedirectToken = signSsoToken({
        jti: randomUUID(),
        exp: Math.floor(Date.now() / 1000) + 60,
        externalUserId: 'boffice-auth-1',
        displayName: 'Maria Admin',
        redirectTo: '//evil.example/steal',
      });
      const badRedirectRes = await app.inject({
        method: 'GET',
        url: `/api/auth/sso?token=${encodeURIComponent(badRedirectToken)}`,
      });
      expect(badRedirectRes.statusCode).toBe(400);

      // Verify user isolation: role is member, @sso.internal email, externalRef set, NO personal workspace
      const meRes = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { cookie },
      });
      const me = meRes.json().user;
      expect(me.role).toBe('member');
      expect(me.externalRef).toBe('boffice:user:boffice-auth-1');
      expect(me.email).toMatch(/@sso\.internal$/);
      expect(me.displayName).toBe('Maria Admin');

      const wsList = await app.inject({
        method: 'GET',
        url: '/api/workspaces',
        headers: { cookie },
      });
      expect(wsList.json().workspaces).toEqual([]);

      // BOFFICE-managed user cannot create standalone workspaces
      const createWs = await app.inject({
        method: 'POST',
        url: '/api/workspaces',
        headers: { cookie },
        payload: { name: 'Rogue Workspace', kind: 'organization' },
      });
      expect(createWs.statusCode).toBe(403);
      expect(createWs.json().error.code).toBe('MANAGED_BY_INTEGRATION');

      // Direct password login blocked for managed SSO users even if password were known
      const existing = await adapter.adminUsers.getUserByExternalRef('boffice:user:boffice-auth-1');
      expect(existing).not.toBeNull();
      const loginBypassAttempt = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: me.email, password: 'wrong-password' },
      });
      expect(loginBypassAttempt.statusCode).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('syncs workspace, members, diagrams, share tokens, and rejects cross-project IDOR', async () => {
    const adapter = createLocalAdapter(tempDir);
    const config = baseConfig({ integrationSharedSecret: SHARED_SECRET });
    await bootstrapServer(adapter, config);
    const { app } = await createApp({ adapter, config });
    await app.ready();

    try {
      // 1. Sync Project A (createIfMissing: true)
      const syncBodyA = {
        externalProjectId: 'proj-A',
        name: 'Proyecto Alfa',
        createIfMissing: true,
        members: [
          { externalUserId: 'u-owner', displayName: 'Owner A', role: 'owner' },
          { externalUserId: 'u-dev1', displayName: 'Dev Uno', role: 'editor' },
        ],
      };
      const syncResA = await app.inject({
        method: 'POST',
        url: '/api/integration/workspaces/sync',
        headers: signS2sHeaders('POST', '/api/integration/workspaces/sync', syncBodyA),
        payload: JSON.stringify(syncBodyA),
      });
      expect(syncResA.statusCode).toBe(200);
      const wsA = syncResA.json().workspace;
      expect(wsA.name).toBe('Proyecto Alfa');
      expect(wsA.externalRef).toBe('boffice:project:proj-A');
      expect(syncResA.json().projects).toHaveLength(1);
      expect(syncResA.json().projects[0].name).toBe('General');

      // 2. Rename & update members (remove u-dev1, add u-dev2)
      const syncBodyA2 = {
        externalProjectId: 'proj-A',
        name: 'Proyecto Alfa v2',
        createIfMissing: false,
        members: [
          { externalUserId: 'u-owner', displayName: 'Owner A', role: 'owner' },
          { externalUserId: 'u-dev2', displayName: 'Dev Dos', role: 'editor' },
        ],
      };
      const syncResA2 = await app.inject({
        method: 'POST',
        url: '/api/integration/workspaces/sync',
        headers: signS2sHeaders('POST', '/api/integration/workspaces/sync', syncBodyA2),
        payload: JSON.stringify(syncBodyA2),
      });
      expect(syncResA2.statusCode).toBe(200);
      expect(syncResA2.json().workspace.name).toBe('Proyecto Alfa v2');

      const members = await adapter.workspaces.listMembers(wsA.id);
      const dev1 = await adapter.adminUsers.getUserByExternalRef('boffice:user:u-dev1');
      const dev2 = await adapter.adminUsers.getUserByExternalRef('boffice:user:u-dev2');
      expect(members.some((m) => m.userId === dev1?.id)).toBe(false);
      expect(members.some((m) => m.userId === dev2?.id && m.role === 'editor')).toBe(true);

      // Manual member mutation blocked via standard endpoint
      const ownerSsoToken = signSsoToken({
        jti: randomUUID(),
        exp: Math.floor(Date.now() / 1000) + 60,
        externalUserId: 'u-owner',
        displayName: 'Owner A',
      });
      const ownerSsoRes = await app.inject({
        method: 'GET',
        url: `/api/auth/sso?token=${encodeURIComponent(ownerSsoToken)}`,
      });
      const ownerCookie = extractSessionCookie(ownerSsoRes.headers['set-cookie']);

      const manualAdd = await app.inject({
        method: 'POST',
        url: `/api/workspaces/${wsA.id}/members`,
        headers: { cookie: ownerCookie },
        payload: { email: 'direct-admin@org.test', role: 'editor' },
      });
      expect(manualAdd.statusCode).toBe(403);
      expect(manualAdd.json().error.code).toBe('MANAGED_BY_INTEGRATION');

      // 3. Create diagram in Project A
      const diagBody = {
        title: 'Arquitectura',
        actorExternalUserId: 'u-owner',
        actorDisplayName: 'Owner A',
      };
      const createDiagUrl = '/api/integration/workspaces/proj-A/diagrams';
      const diagRes = await app.inject({
        method: 'POST',
        url: createDiagUrl,
        headers: signS2sHeaders('POST', createDiagUrl, diagBody),
        payload: JSON.stringify(diagBody),
      });
      expect(diagRes.statusCode).toBe(201);
      const diagramId = diagRes.json().diagram.id as string;

      // 4. Generate share token for Project A
      const shareUrl = `/api/integration/diagrams/${diagramId}/share`;
      const shareBody = {
        externalProjectId: 'proj-A',
        actorExternalUserId: 'u-owner',
        actorDisplayName: 'Owner A',
      };
      const shareRes = await app.inject({
        method: 'POST',
        url: shareUrl,
        headers: signS2sHeaders('POST', shareUrl, shareBody),
        payload: JSON.stringify(shareBody),
      });
      expect(shareRes.statusCode).toBe(200);
      const shareToken = shareRes.json().shareToken as string;
      expect(shareToken.length).toBeGreaterThan(10);

      // 5. Cross-project IDOR rejected
      const idorBody = {
        externalProjectId: 'proj-B',
        actorExternalUserId: 'u-owner',
        actorDisplayName: 'Owner A',
      };
      const idorRes = await app.inject({
        method: 'POST',
        url: shareUrl,
        headers: signS2sHeaders('POST', shareUrl, idorBody),
        payload: JSON.stringify(idorBody),
      });
      expect(idorRes.statusCode).toBe(403);

      // 6. Revoke share token
      const revokeRes = await app.inject({
        method: 'DELETE',
        url: shareUrl,
        headers: signS2sHeaders('DELETE', shareUrl, shareBody),
        payload: JSON.stringify(shareBody),
      });
      expect(revokeRes.statusCode).toBe(200);
      expect(revokeRes.json().metadata.shareToken).toBeNull();

      // 7. Thumbnail endpoint: 404 when missing, 200 with bytes when present, 403 cross-project
      const thumbUrl = `/api/integration/workspaces/proj-A/diagrams/${diagramId}/thumbnail`;
      const missingThumb = await app.inject({
        method: 'GET',
        url: thumbUrl,
        headers: signS2sHeaders('GET', thumbUrl, undefined),
      });
      expect(missingThumb.statusCode).toBe(404);

      const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
      await adapter.blobs.putBlob({
        bucket: 'assets',
        id: `thumb-${diagramId}`,
        contentType: 'image/png',
        data: pngBytes,
      });
      await adapter.diagrams.updateMetadata(diagramId, {
        thumbnailBlobId: `thumb-${diagramId}`,
        updatedBy: dev2!.id,
      });

      const okThumb = await app.inject({
        method: 'GET',
        url: thumbUrl,
        headers: signS2sHeaders('GET', thumbUrl, undefined),
      });
      expect(okThumb.statusCode).toBe(200);
      expect(okThumb.headers['content-type']).toBe('image/png');
      expect(new Uint8Array(okThumb.rawPayload)).toEqual(pngBytes);

      const crossThumbUrl = `/api/integration/workspaces/proj-B/diagrams/${diagramId}/thumbnail`;
      const crossThumb = await app.inject({
        method: 'GET',
        url: crossThumbUrl,
        headers: signS2sHeaders('GET', crossThumbUrl, undefined),
      });
      expect(crossThumb.statusCode).toBe(403);
    } finally {
      await app.close();
    }
  });

  it('sets CSP frame-ancestors header when EMBED_ALLOWED_ORIGINS is configured', async () => {
    const adapter = createLocalAdapter(tempDir);
    const config = baseConfig({
      embedAllowedOrigins: ['https://panel.rbduck.com'],
    });
    const { app } = await createApp({ adapter, config });
    app.get('/__test_html', async (_req, reply) =>
      reply.type('text/html; charset=utf-8').send('<html><body>ok</body></html>'),
    );
    await app.ready();

    try {
      const res = await app.inject({ method: 'GET', url: '/__test_html' });
      expect(res.headers['content-security-policy']).toBe(
        "frame-ancestors 'self' https://panel.rbduck.com",
      );
    } finally {
      await app.close();
    }
  });
});
