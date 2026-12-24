import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLocalAdapter } from '@rubber-draw/adapter-local';
import { createApp } from './app.js';
import { bootstrapServer } from './bootstrap.js';
import type { ServerConfig } from './config.js';

interface WsQueue {
  next: () => Promise<Record<string, unknown>>;
  close: () => Promise<void>;
  ws: WebSocket;
}

function attachQueue(ws: WebSocket): WsQueue {
  const buffer: Array<Record<string, unknown>> = [];
  const waiters: Array<(msg: Record<string, unknown>) => void> = [];

  ws.on('message', (data) => {
    const parsed = JSON.parse(data.toString()) as Record<string, unknown>;
    const waiter = waiters.shift();
    if (waiter) {
      waiter(parsed);
    } else {
      buffer.push(parsed);
    }
  });

  return {
    ws,
    next: () => {
      const queued = buffer.shift();
      if (queued) return Promise.resolve(queued);
      return new Promise<Record<string, unknown>>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('WS message timeout')), 3000);
        waiters.push((msg) => {
          clearTimeout(timeout);
          resolve(msg);
        });
      });
    },
    close: () =>
      new Promise<void>((resolve) => {
        if (ws.readyState === ws.CLOSED) {
          resolve();
          return;
        }
        ws.once('close', () => resolve());
        ws.terminate();
      }),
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

async function loginCookie(
  app: FastifyInstance,
  email: string,
  password: string,
): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { email, password },
  });
  expect(res.statusCode).toBe(200);
  return extractSessionCookie(res.headers['set-cookie']);
}

describe('apps/server integration tests (HTTP + WebSocket)', () => {
  let tempDir: string;
  let app: FastifyInstance;
  let config: ServerConfig;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'rubber-draw-server-'));
    config = {
      port: 3000,
      host: '127.0.0.1',
      nodeEnv: 'test',
      appName: 'Rubber Draw',
      backendProvider: 'local',
      localDataDir: tempDir,
      appOrigin: 'http://localhost:5173',
      allowedOrigins: ['http://localhost:5173'],
      cookieSecure: false,
      allowSelfSignup: true,
      appwriteAutoSetup: false,
      bootstrapAdminEmail: 'admin@org.test',
      bootstrapAdminPassword: 'admin-password-123',
      collabFlushDebounceMs: 5000,
      embedAllowedOrigins: [],
    };
    const adapter = createLocalAdapter(tempDir);
    await bootstrapServer(adapter, config);
    const created = await createApp({ adapter, config, logger: false });
    app = created.app;
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  it('healthcheck, bootstrap admin login, /me, logout', async () => {
    const health = await app.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toEqual({ ok: true, provider: 'local', backendOk: true });

    const unauth = await app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(unauth.json().user).toBeNull();

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'admin@org.test', password: 'admin-password-123' },
    });
    expect(loginRes.statusCode).toBe(200);
    const rawSetCookie = String(loginRes.headers['set-cookie']);
    expect(rawSetCookie).toMatch(/HttpOnly/i);
    const cookie = extractSessionCookie(loginRes.headers['set-cookie']);

    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.role).toBe('admin');

    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie },
    });
    expect(logoutRes.statusCode).toBe(204);

    const afterLogout = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie },
    });
    expect(afterLogout.json().user).toBeNull();
  });

  it('gates pending users until admin approval and blocks disabled users', async () => {
    const signup = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        email: 'newuser@org.test',
        password: 'password-123',
        displayName: 'New User',
      },
    });
    expect(signup.statusCode).toBe(201);
    const userId = signup.json().user.id as string;
    const userCookie = extractSessionCookie(signup.headers['set-cookie']);

    // Pending user gets 403 on data endpoints
    const blockedWs = await app.inject({
      method: 'GET',
      url: '/api/workspaces',
      headers: { cookie: userCookie },
    });
    expect(blockedWs.statusCode).toBe(403);

    // Admin approves user
    const adminCookie = await loginCookie(app, 'admin@org.test', 'admin-password-123');
    const approve = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${userId}`,
      headers: { cookie: adminCookie },
      payload: { status: 'active' },
    });
    expect(approve.statusCode).toBe(200);
    expect(approve.json().user.status).toBe('active');

    // Now workspaces endpoint works
    const allowedWs = await app.inject({
      method: 'GET',
      url: '/api/workspaces',
      headers: { cookie: userCookie },
    });
    expect(allowedWs.statusCode).toBe(200);

    // Disabling user prevents login
    await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${userId}`,
      headers: { cookie: adminCookie },
      payload: { status: 'disabled' },
    });
    const disabledLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'newuser@org.test', password: 'password-123' },
    });
    expect(disabledLogin.statusCode).toBe(403);
  });

  it('enforces private diagram isolation, explicit grants, optimistic concurrency, and public share links', async () => {
    const adminCookie = await loginCookie(app, 'admin@org.test', 'admin-password-123');

    // Create editor user
    const editorRes = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
      payload: {
        email: 'editor@org.test',
        password: 'password-123',
        displayName: 'Editor',
        status: 'active',
      },
    });
    const editorId = editorRes.json().user.id as string;
    const editorCookie = await loginCookie(app, 'editor@org.test', 'password-123');

    // Create org workspace and add editor
    const wsRes = await app.inject({
      method: 'POST',
      url: '/api/workspaces',
      headers: { cookie: adminCookie },
      payload: { name: 'Engineering', kind: 'organization' },
    });
    const wsId = wsRes.json().workspace.id as string;

    const addMemberRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/members`,
      headers: { cookie: adminCookie },
      payload: { userId: editorId, role: 'editor' },
    });
    expect(addMemberRes.statusCode).toBe(201);
    expect(addMemberRes.json().member.displayName).toBe('Editor');
    expect(addMemberRes.json().member.email).toBe('editor@org.test');

    const listMembersRes = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsId}/members`,
      headers: { cookie: adminCookie },
    });
    expect(listMembersRes.statusCode).toBe(200);
    const listedMembers = listMembersRes.json().members as Array<{
      userId: string;
      displayName?: string;
      email?: string;
    }>;
    expect(listedMembers.find((m) => m.email === 'admin@org.test')?.displayName).toBeTruthy();
    expect(listedMembers.find((m) => m.userId === editorId)).toMatchObject({
      displayName: 'Editor',
      email: 'editor@org.test',
    });

    // Create project & private diagram
    const projRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/projects`,
      headers: { cookie: adminCookie },
      payload: { name: 'Core Platform' },
    });
    const projId = projRes.json().project.id as string;

    // Upload two assets: one referenced, one unreferenced
    await app.inject({
      method: 'PUT',
      url: '/api/blobs/assets/img_referenced',
      headers: { cookie: adminCookie },
      payload: {
        contentType: 'image/png',
        dataBase64: Buffer.from('PNG_DATA_OK').toString('base64'),
      },
    });
    await app.inject({
      method: 'PUT',
      url: '/api/blobs/assets/img_secret',
      headers: { cookie: adminCookie },
      payload: {
        contentType: 'image/png',
        dataBase64: Buffer.from('SECRET_DATA').toString('base64'),
      },
    });

    const diagRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projId}/diagrams`,
      headers: { cookie: adminCookie },
      payload: {
        title: 'Secret Architecture',
        visibility: 'private',
        initialSnapshot: {
          elements: [{ id: 'el-img', version: 1, versionNonce: 1, type: 'image', fileId: 'img_referenced' }],
          appState: {},
        },
      },
    });
    const diagId = diagRes.json().diagram.id as string;

    // Editor cannot list or read private diagram
    const editorList = await app.inject({
      method: 'GET',
      url: `/api/projects/${projId}/diagrams`,
      headers: { cookie: editorCookie },
    });
    expect(editorList.json().diagrams).toHaveLength(0);

    const editorGet = await app.inject({
      method: 'GET',
      url: `/api/diagrams/${diagId}`,
      headers: { cookie: editorCookie },
    });
    expect(editorGet.statusCode).toBe(403);

    // Explicit write grant lets editor access & save
    const grantRes = await app.inject({
      method: 'PUT',
      url: `/api/diagrams/${diagId}/grants`,
      headers: { cookie: adminCookie },
      payload: { userId: editorId, permission: 'write' },
    });
    expect(grantRes.statusCode).toBe(200);
    expect(grantRes.json().grant.displayName).toBe('Editor');
    expect(grantRes.json().grant.email).toBe('editor@org.test');

    const listGrantsRes = await app.inject({
      method: 'GET',
      url: `/api/diagrams/${diagId}/grants`,
      headers: { cookie: adminCookie },
    });
    expect(listGrantsRes.statusCode).toBe(200);
    expect(listGrantsRes.json().grants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          userId: editorId,
          displayName: 'Editor',
          email: 'editor@org.test',
        }),
      ]),
    );

    const editorGetAfter = await app.inject({
      method: 'GET',
      url: `/api/diagrams/${diagId}`,
      headers: { cookie: editorCookie },
    });
    expect(editorGetAfter.statusCode).toBe(200);

    const saveOk = await app.inject({
      method: 'PUT',
      url: `/api/diagrams/${diagId}/snapshot`,
      headers: { cookie: editorCookie },
      payload: {
        expectedRevision: 0,
        snapshot: {
          elements: [{ id: 'el-img', version: 2, versionNonce: 5, type: 'image', fileId: 'img_referenced' }],
          appState: { gridModeEnabled: true },
        },
      },
    });
    expect(saveOk.statusCode).toBe(200);
    expect(saveOk.json().metadata.revision).toBe(1);

    // Stale expectedRevision returns 409
    const saveConflict = await app.inject({
      method: 'PUT',
      url: `/api/diagrams/${diagId}/snapshot`,
      headers: { cookie: editorCookie },
      payload: {
        expectedRevision: 0,
        snapshot: { elements: [], appState: {} },
      },
    });
    expect(saveConflict.statusCode).toBe(409);

    // Public read-only shareToken
    const shareRes = await app.inject({
      method: 'POST',
      url: `/api/diagrams/${diagId}/share`,
      headers: { cookie: adminCookie },
    });
    const shareToken = shareRes.json().shareToken as string;

    const pubGet = await app.inject({
      method: 'GET',
      url: `/api/public/diagrams/${shareToken}`,
    });
    expect(pubGet.statusCode).toBe(200);
    expect(pubGet.json().metadata.title).toBe('Secret Architecture');

    // Referenced asset allowed, unreferenced asset blocked
    const refAsset = await app.inject({
      method: 'GET',
      url: `/api/public/diagrams/${shareToken}/assets/img_referenced`,
    });
    expect(refAsset.statusCode).toBe(200);
    expect(refAsset.body).toBe('PNG_DATA_OK');

    const secretAsset = await app.inject({
      method: 'GET',
      url: `/api/public/diagrams/${shareToken}/assets/img_secret`,
    });
    expect(secretAsset.statusCode).toBe(404);

    // Revoking token returns 404
    await app.inject({
      method: 'DELETE',
      url: `/api/diagrams/${diagId}/share`,
      headers: { cookie: adminCookie },
    });
    const revokedGet = await app.inject({
      method: 'GET',
      url: `/api/public/diagrams/${shareToken}`,
    });
    expect(revokedGet.statusCode).toBe(404);
  });

  it('supports real-time WebSocket collab, enforces viewer RO, and flushes on empty', async () => {
    const adminCookie = await loginCookie(app, 'admin@org.test', 'admin-password-123');

    // Create viewer & second editor
    const viewerRes = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
      payload: { email: 'viewer@org.test', password: 'password-123', displayName: 'Viewer', status: 'active' },
    });
    const editor2Res = await app.inject({
      method: 'POST',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
      payload: { email: 'editor2@org.test', password: 'password-123', displayName: 'Editor 2', status: 'active' },
    });
    const viewerCookie = await loginCookie(app, 'viewer@org.test', 'password-123');
    const editor2Cookie = await loginCookie(app, 'editor2@org.test', 'password-123');

    const wsRes = await app.inject({
      method: 'POST',
      url: '/api/workspaces',
      headers: { cookie: adminCookie },
      payload: { name: 'Collab Team', kind: 'organization' },
    });
    const wsId = wsRes.json().workspace.id as string;

    await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/members`,
      headers: { cookie: adminCookie },
      payload: { userId: viewerRes.json().user.id, role: 'viewer' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/members`,
      headers: { cookie: adminCookie },
      payload: { userId: editor2Res.json().user.id, role: 'editor' },
    });

    const projRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/projects`,
      headers: { cookie: adminCookie },
      payload: { name: 'Sprint 1' },
    });
    const diagRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projRes.json().project.id}/diagrams`,
      headers: { cookie: adminCookie },
      payload: { title: 'Live Board', visibility: 'workspace' },
    });
    const diagId = diagRes.json().diagram.id as string;

    // 1. Unauthenticated WS upgrade fails with 401
    await expect(app.injectWS(`/ws/collab/${diagId}`)).rejects.toThrow(/401/);

    // 2. Viewer receives canWrite: false and cannot mutate
    let viewerQ!: WsQueue;
    await app.injectWS(
      `/ws/collab/${diagId}`,
      { headers: { cookie: viewerCookie } },
      { onInit: (ws) => { viewerQ = attachQueue(ws); } },
    );
    const viewerInit = await viewerQ.next();
    expect(viewerInit.type).toBe('init');
    expect(viewerInit.canWrite).toBe(false);

    viewerQ.ws.send(JSON.stringify({
      type: 'elements_delta',
      elements: [{ id: 'bad', version: 1, versionNonce: 1 }],
    }));
    const roError = await viewerQ.next();
    expect(roError.type).toBe('error');
    expect(roError.code).toBe('READ_ONLY');
    await viewerQ.close();

    // 3. Two editors collaborate live and flush-on-empty persists state
    let ed1!: WsQueue;
    let ed2!: WsQueue;
    await app.injectWS(
      `/ws/collab/${diagId}`,
      { headers: { cookie: adminCookie } },
      { onInit: (ws) => { ed1 = attachQueue(ws); } },
    );
    const ed1Init = await ed1.next();
    expect(ed1Init.type).toBe('init');
    expect(ed1Init.canWrite).toBe(true);

    await app.injectWS(
      `/ws/collab/${diagId}`,
      { headers: { cookie: editor2Cookie } },
      { onInit: (ws) => { ed2 = attachQueue(ws); } },
    );
    const ed2Init = await ed2.next();
    expect(ed2Init.type).toBe('init');
    // Consume collaborator join event on ed1
    const joinNotice = await ed1.next();
    expect(joinNotice.type).toBe('collaborators');

    // Ephemeral pointer broadcast
    ed1.ws.send(JSON.stringify({
      type: 'pointer',
      pointer: { x: 120, y: 240, tool: 'pointer' },
      button: 'up',
    }));
    const ptrMsg = await ed2.next();
    expect(ptrMsg.type).toBe('pointer');
    expect((ptrMsg.pointer as { x: number }).x).toBe(120);

    // Live elements delta broadcast
    ed1.ws.send(JSON.stringify({
      type: 'elements_delta',
      elements: [{ id: 'box-1', version: 1, versionNonce: 42, type: 'rectangle' }],
    }));
    const deltaMsg = await ed2.next();
    expect(deltaMsg.type).toBe('elements_delta');
    expect((deltaMsg.elements as Array<{ id: string }>)[0]?.id).toBe('box-1');

    // Both disconnect -> flush-on-empty persists reconciled scene
    await ed1.close();
    await ed2.close();
    await new Promise((resolve) => setTimeout(resolve, 150));

    const persisted = await app.inject({
      method: 'GET',
      url: `/api/diagrams/${diagId}`,
      headers: { cookie: adminCookie },
    });
    expect(persisted.statusCode).toBe(200);
    expect(persisted.json().metadata.revision).toBe(1);
    expect(persisted.json().snapshot.elements[0]?.id).toBe('box-1');
  });

  it('serves built SPA fallback with runtime APP_NAME and favicon while keeping /api 404 as JSON', async () => {
    const webDir = join(tempDir, 'web-dist');
    await mkdir(webDir, { recursive: true });
    await writeFile(
      join(webDir, 'index.html'),
      [
        '<!doctype html><html><head>',
        '<title>Rubber Draw</title>',
        '<meta name="application-name" content="Rubber Draw" />',
        '<meta name="apple-mobile-web-app-title" content="Rubber Draw" />',
        '<meta property="og:site_name" content="Rubber Draw" />',
        '<meta property="og:title" content="Rubber Draw" />',
        '<meta name="twitter:title" content="Rubber Draw" />',
        '</head><body>SPA_OK</body></html>',
      ].join('\n'),
      'utf8',
    );
    await writeFile(join(webDir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8');

    const adapter = createLocalAdapter(tempDir);
    const { app: spaApp } = await createApp({
      adapter,
      config: { ...config, appName: 'Diagramas RB Duck', staticWebDir: webDir },
      logger: false,
    });
    await spaApp.ready();

    try {
      const rootRes = await spaApp.inject({ method: 'GET', url: '/' });
      expect(rootRes.statusCode).toBe(200);
      expect(rootRes.body).toContain('<title>Diagramas RB Duck</title>');
      expect(rootRes.body).toContain('content="Diagramas RB Duck"');
      expect(rootRes.body).toContain('window.__RUBBER_DRAW_CONFIG__={"appName":"Diagramas RB Duck"};');

      const spaRes = await spaApp.inject({ method: 'GET', url: '/diagram/some-id' });
      expect(spaRes.statusCode).toBe(200);
      expect(spaRes.body).toContain('SPA_OK');
      expect(spaRes.body).toContain('<title>Diagramas RB Duck</title>');

      const faviconRes = await spaApp.inject({ method: 'GET', url: '/favicon.svg' });
      expect(faviconRes.statusCode).toBe(200);
      expect(faviconRes.body).toContain('<svg');

      const cfgRes = await spaApp.inject({ method: 'GET', url: '/api/config' });
      expect(cfgRes.statusCode).toBe(200);
      expect(cfgRes.json()).toEqual({ appName: 'Diagramas RB Duck' });

      const apiRes = await spaApp.inject({ method: 'GET', url: '/api/non-existent' });
      expect(apiRes.statusCode).toBe(404);
      expect(apiRes.json().error.code).toBe('NOT_FOUND');
    } finally {
      await spaApp.close();
    }
  });

  it('allows bodyless chunked POST without Content-Type (HTTP/2 proxy) and still rejects unsupported media types', async () => {
    const cookie = await loginCookie(app, 'admin@org.test', 'admin-password-123');

    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: {
        cookie,
        'transfer-encoding': 'chunked',
      },
    });
    expect(logoutRes.statusCode).toBe(204);

    const xmlRes = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: {
        'content-type': 'application/xml',
      },
      payload: '<logout/>',
    });
    expect(xmlRes.statusCode).toBe(415);
  });
});
