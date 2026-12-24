import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
  type BackendAdapter,
  type DiagramMetadata,
  type Project,
  type User,
  type Workspace,
} from '@rubber-draw/domain';
import { setSessionCookie } from '../auth-helpers.js';
import type { ServerConfig } from '../config.js';

const MAX_CLOCK_SKEW_SECONDS = 60;
const BOFFICE_USER_PREFIX = 'boffice:user:';
const BOFFICE_PROJECT_PREFIX = 'boffice:project:';

const ssoPayloadSchema = z.object({
  jti: z.string().min(1).max(128),
  exp: z.number().int(),
  externalUserId: z.string().min(1).max(100),
  displayName: z.string().min(1).max(128),
  redirectTo: z.string().max(512).optional(),
});

const syncMemberSchema = z.object({
  externalUserId: z.string().min(1).max(100),
  displayName: z.string().min(1).max(128),
  role: z.enum(['owner', 'editor', 'viewer']),
});

const syncWorkspaceBodySchema = z.object({
  externalProjectId: z.string().min(1).max(100),
  name: z.string().min(1).max(128),
  createIfMissing: z.boolean().optional(),
  members: z.array(syncMemberSchema).min(1),
});

const createIntegrationDiagramBodySchema = z.object({
  title: z.string().min(1).max(255),
  actorExternalUserId: z.string().min(1).max(100),
  actorDisplayName: z.string().min(1).max(128),
  projectId: z.string().min(1).optional(),
});

const shareDiagramBodySchema = z.object({
  actorExternalUserId: z.string().min(1).max(100),
  actorDisplayName: z.string().min(1).max(128),
  externalProjectId: z.string().min(1).max(100),
  regenerate: z.boolean().optional(),
});

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b) || a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function sanitizeExternalIdForEmail(externalUserId: string): string {
  const cleaned = externalUserId
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 48);
  if (cleaned.length >= 4 && cleaned === externalUserId.toLowerCase()) {
    return cleaned;
  }
  const hash = createHash('sha256').update(externalUserId).digest('hex').slice(0, 16);
  return cleaned ? `${cleaned.slice(0, 28)}.${hash}` : hash;
}

function sanitizeRedirectTo(raw: string | undefined): string {
  if (!raw || raw.trim() === '') return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    throw new ValidationError('Invalid redirectTo path', 'INVALID_REDIRECT');
  }
  if (/[\r\n]/.test(trimmed)) {
    throw new ValidationError('Invalid redirectTo path', 'INVALID_REDIRECT');
  }
  return trimmed;
}

async function ensureIntegrationUser(
  adapter: BackendAdapter,
  externalUserId: string,
  displayName: string,
): Promise<User> {
  const externalRef = `${BOFFICE_USER_PREFIX}${externalUserId.trim()}`;
  const cleanName = displayName.trim() || 'BOFFICE User';
  const existing = await adapter.adminUsers.getUserByExternalRef(externalRef);
  if (existing) {
    let user = existing;
    if (user.displayName !== cleanName) {
      user = await adapter.adminUsers.updateDisplayName(user.id, cleanName);
    }
    if (user.status !== 'active') {
      user = await adapter.adminUsers.setUserStatus(user.id, 'active');
    }
    return user;
  }

  const sanitized = sanitizeExternalIdForEmail(externalUserId.trim());
  const email = `boffice.${sanitized}@sso.internal`;
  const randomPassword = randomBytes(32).toString('base64url');
  return adapter.adminUsers.createUser({
    email,
    password: randomPassword,
    displayName: cleanName,
    role: 'member',
    status: 'active',
    externalRef,
  });
}

async function ensureDefaultProject(
  adapter: BackendAdapter,
  workspace: Workspace,
  createdByUserId: string,
): Promise<{ projects: Project[]; defaultProject: Project }> {
  const existing = await adapter.projects.listByWorkspace(workspace.id);
  if (existing.length > 0) {
    const general = existing.find((p) => p.name.toLowerCase() === 'general');
    return { projects: existing, defaultProject: general ?? existing[0]! };
  }
  const created = await adapter.projects.create({
    workspaceId: workspace.id,
    name: 'General',
    description: 'Diagramas generales del proyecto',
    createdBy: createdByUserId,
  });
  return { projects: [created], defaultProject: created };
}

interface IntegrationDiagramSummary extends DiagramMetadata {
  projectName: string;
}

async function listWorkspaceDiagrams(
  adapter: BackendAdapter,
  projects: Project[],
): Promise<IntegrationDiagramSummary[]> {
  const result: IntegrationDiagramSummary[] = [];
  for (const project of projects) {
    const diagrams = await adapter.diagrams.listByProject(project.id);
    for (const d of diagrams) {
      result.push({ ...d, projectName: project.name });
    }
  }
  result.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  return result;
}

export function registerIntegrationRoutes(
  app: FastifyInstance,
  adapter: BackendAdapter,
  config: ServerConfig,
): void {
  const secret = config.integrationSharedSecret;
  if (!secret) return;

  const usedJtis = new Map<string, number>();

  function pruneUsedJtis(nowSec: number): void {
    for (const [jti, exp] of usedJtis.entries()) {
      if (exp < nowSec) {
        usedJtis.delete(jti);
      }
    }
  }

  // SSO entrypoint (mounted at /api/auth/sso)
  app.get<{ Querystring: { token?: string } }>('/api/auth/sso', async (req, reply) => {
    const rawToken = req.query.token;
    if (!rawToken || typeof rawToken !== 'string') {
      throw new UnauthorizedError('Missing SSO token', 'SSO_TOKEN_MISSING');
    }
    const dotIdx = rawToken.indexOf('.');
    if (dotIdx <= 0 || dotIdx === rawToken.length - 1 || rawToken.indexOf('.', dotIdx + 1) !== -1) {
      throw new UnauthorizedError('Malformed SSO token', 'SSO_TOKEN_INVALID');
    }

    const payloadB64 = rawToken.slice(0, dotIdx);
    const sigB64 = rawToken.slice(dotIdx + 1);
    const expectedSigB64 = createHmac('sha256', secret).update(payloadB64).digest('base64url');
    if (!timingSafeStringEqual(sigB64, expectedSigB64)) {
      throw new UnauthorizedError('Invalid SSO token signature', 'SSO_TOKEN_INVALID');
    }

    let decodedJson: unknown;
    try {
      decodedJson = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    } catch {
      throw new UnauthorizedError('Invalid SSO token payload', 'SSO_TOKEN_INVALID');
    }

    const parsed = ssoPayloadSchema.safeParse(decodedJson);
    if (!parsed.success) {
      throw new UnauthorizedError('Invalid SSO token claims', 'SSO_TOKEN_INVALID');
    }
    const payload = parsed.data;
    const nowSec = Math.floor(Date.now() / 1000);
    pruneUsedJtis(nowSec);

    if (payload.exp < nowSec) {
      throw new UnauthorizedError('SSO token has expired', 'SSO_TOKEN_EXPIRED');
    }
    if (payload.exp > nowSec + 300) {
      throw new UnauthorizedError('SSO token lifetime exceeds maximum', 'SSO_TOKEN_INVALID');
    }
    if (usedJtis.has(payload.jti)) {
      throw new UnauthorizedError('SSO token has already been used', 'SSO_TOKEN_REPLAYED');
    }
    usedJtis.set(payload.jti, payload.exp);

    const safeRedirect = sanitizeRedirectTo(payload.redirectTo);
    const user = await ensureIntegrationUser(adapter, payload.externalUserId, payload.displayName);
    const session = await adapter.auth.createSessionForUser(user.id);
    setSessionCookie(reply, session.token, session.expiresAt, config);
    return reply.redirect(safeRedirect);
  });

  // Scoped S2S plugin with raw body capture for exact HMAC verification
  void app.register(async (scoped) => {
    const rawBodies = new WeakMap<FastifyRequest, string>();

    scoped.removeContentTypeParser('application/json');
    scoped.addContentTypeParser(
      'application/json',
      { parseAs: 'string' },
      (req, body, done) => {
        const raw = typeof body === 'string' ? body : '';
        rawBodies.set(req, raw);
        if (!raw.trim()) {
          done(null, {});
          return;
        }
        try {
          done(null, JSON.parse(raw));
        } catch (err) {
          done(err as Error);
        }
      },
    );

    scoped.addHook('preHandler', async (req) => {
      const tsHeader = req.headers['x-integration-timestamp'];
      const sigHeader = req.headers['x-integration-signature'];
      if (typeof tsHeader !== 'string' || typeof sigHeader !== 'string') {
        throw new UnauthorizedError('Missing integration signature headers', 'INTEGRATION_AUTH_REQUIRED');
      }
      const ts = Number(tsHeader);
      const nowSec = Math.floor(Date.now() / 1000);
      if (!Number.isInteger(ts) || Math.abs(nowSec - ts) > MAX_CLOCK_SKEW_SECONDS) {
        throw new UnauthorizedError('Integration request timestamp out of range', 'INTEGRATION_TIMESTAMP_EXPIRED');
      }

      const rawBody = rawBodies.get(req) ?? '';
      const canonical = `${tsHeader}.${req.method.toUpperCase()}.${req.url}.${rawBody}`;
      const expectedSig = createHmac('sha256', secret).update(canonical).digest('hex');
      if (!timingSafeHexEqual(sigHeader, expectedSig)) {
        throw new UnauthorizedError('Invalid integration signature', 'INTEGRATION_SIGNATURE_INVALID');
      }
    });

    scoped.post('/api/integration/workspaces/sync', async (req) => {
      const body = syncWorkspaceBodySchema.parse(req.body);
      const externalRef = `${BOFFICE_PROJECT_PREFIX}${body.externalProjectId.trim()}`;
      const desiredName = body.name.trim();

      let ws = await adapter.workspaces.getByExternalRef(externalRef);
      if (!ws && !body.createIfMissing) {
        return {
          exists: false,
          workspace: null,
          defaultProjectId: null,
          projects: [],
          diagrams: [],
        };
      }

      const provisioned: Array<{ user: User; role: 'owner' | 'editor' | 'viewer' }> = [];
      const seenUserIds = new Set<string>();
      for (const m of body.members) {
        const user = await ensureIntegrationUser(adapter, m.externalUserId, m.displayName);
        if (seenUserIds.has(user.id)) continue;
        seenUserIds.add(user.id);
        provisioned.push({ user, role: m.role });
      }

      const ownerEntry = provisioned.find((p) => p.role === 'owner') ?? provisioned[0]!;
      if (!ws) {
        ws = await adapter.workspaces.create({
          name: desiredName,
          kind: 'organization',
          ownerUserId: ownerEntry.user.id,
          externalRef,
        });
      } else if (ws.name !== desiredName) {
        ws = await adapter.workspaces.updateName(ws.id, desiredName);
      }

      const currentMembers = await adapter.workspaces.listMembers(ws.id);
      const currentByUserId = new Map(currentMembers.map((m) => [m.userId, m]));
      const desiredByUserId = new Map(provisioned.map((p) => [p.user.id, p.role]));

      for (const [userId, targetRole] of desiredByUserId.entries()) {
        const effectiveRole = userId === ws.ownerUserId ? 'owner' : targetRole;
        const existingMember = currentByUserId.get(userId);
        if (!existingMember) {
          await adapter.workspaces.addMember(ws.id, userId, effectiveRole);
        } else if (existingMember.role !== effectiveRole) {
          await adapter.workspaces.updateMemberRole(ws.id, userId, effectiveRole);
        }
      }

      for (const existingMember of currentMembers) {
        if (existingMember.userId === ws.ownerUserId) continue;
        if (!desiredByUserId.has(existingMember.userId)) {
          await adapter.workspaces.removeMember(ws.id, existingMember.userId);
        }
      }

      const { projects, defaultProject } = await ensureDefaultProject(adapter, ws, ws.ownerUserId);
      const diagrams = await listWorkspaceDiagrams(adapter, projects);

      return {
        exists: true,
        workspace: ws,
        defaultProjectId: defaultProject.id,
        projects,
        diagrams,
      };
    });

    scoped.get<{ Params: { externalProjectId: string } }>(
      '/api/integration/workspaces/:externalProjectId',
      async (req) => {
        const externalRef = `${BOFFICE_PROJECT_PREFIX}${req.params.externalProjectId.trim()}`;
        const ws = await adapter.workspaces.getByExternalRef(externalRef);
        if (!ws) {
          return {
            exists: false,
            workspace: null,
            defaultProjectId: null,
            projects: [],
            diagrams: [],
          };
        }
        const { projects, defaultProject } = await ensureDefaultProject(adapter, ws, ws.ownerUserId);
        const diagrams = await listWorkspaceDiagrams(adapter, projects);
        return {
          exists: true,
          workspace: ws,
          defaultProjectId: defaultProject.id,
          projects,
          diagrams,
        };
      },
    );

    scoped.post<{ Params: { externalProjectId: string } }>(
      '/api/integration/workspaces/:externalProjectId/diagrams',
      async (req, reply) => {
        const body = createIntegrationDiagramBodySchema.parse(req.body);
        const externalRef = `${BOFFICE_PROJECT_PREFIX}${req.params.externalProjectId.trim()}`;
        const ws = await adapter.workspaces.getByExternalRef(externalRef);
        if (!ws) {
          throw new NotFoundError('Integration workspace not enabled for this project');
        }

        const actor = await ensureIntegrationUser(
          adapter,
          body.actorExternalUserId,
          body.actorDisplayName,
        );
        const { projects, defaultProject } = await ensureDefaultProject(adapter, ws, ws.ownerUserId);
        let targetProject = defaultProject;
        if (body.projectId) {
          const match = projects.find((p) => p.id === body.projectId);
          if (!match) {
            throw new NotFoundError('Target folder project not found in workspace');
          }
          targetProject = match;
        }

        const diagram = await adapter.diagrams.create({
          projectId: targetProject.id,
          workspaceId: ws.id,
          title: body.title.trim(),
          visibility: 'workspace',
          createdBy: actor.id,
        });

        return reply.code(201).send({
          diagram: { ...diagram, projectName: targetProject.name },
          workspaceId: ws.id,
        });
      },
    );

    scoped.post<{ Params: { diagramId: string } }>(
      '/api/integration/diagrams/:diagramId/share',
      async (req) => {
        const body = shareDiagramBodySchema.parse(req.body);
        const expectedRef = `${BOFFICE_PROJECT_PREFIX}${body.externalProjectId.trim()}`;
        const diagram = await adapter.diagrams.getMetadata(req.params.diagramId);
        if (!diagram) {
          throw new NotFoundError('Diagram not found');
        }
        const ws = await adapter.workspaces.getById(diagram.workspaceId);
        if (!ws || ws.externalRef !== expectedRef) {
          throw new ForbiddenError('Diagram does not belong to this project workspace');
        }
        const actor = await ensureIntegrationUser(
          adapter,
          body.actorExternalUserId,
          body.actorDisplayName,
        );

        if (diagram.shareToken && !body.regenerate) {
          return { metadata: diagram, shareToken: diagram.shareToken };
        }
        const shareToken = randomBytes(24).toString('base64url');
        const metadata = await adapter.diagrams.setShareToken(diagram.id, shareToken, actor.id);
        return { metadata, shareToken };
      },
    );

    scoped.delete<{ Params: { diagramId: string } }>(
      '/api/integration/diagrams/:diagramId/share',
      async (req) => {
        const body = shareDiagramBodySchema.parse(req.body);
        const expectedRef = `${BOFFICE_PROJECT_PREFIX}${body.externalProjectId.trim()}`;
        const diagram = await adapter.diagrams.getMetadata(req.params.diagramId);
        if (!diagram) {
          throw new NotFoundError('Diagram not found');
        }
        const ws = await adapter.workspaces.getById(diagram.workspaceId);
        if (!ws || ws.externalRef !== expectedRef) {
          throw new ForbiddenError('Diagram does not belong to this project workspace');
        }
        const actor = await ensureIntegrationUser(
          adapter,
          body.actorExternalUserId,
          body.actorDisplayName,
        );
        const metadata = await adapter.diagrams.setShareToken(diagram.id, null, actor.id);
        return { metadata };
      },
    );

    scoped.get<{ Params: { externalProjectId: string; diagramId: string } }>(
      '/api/integration/workspaces/:externalProjectId/diagrams/:diagramId/thumbnail',
      async (req, reply) => {
        const expectedRef = `${BOFFICE_PROJECT_PREFIX}${req.params.externalProjectId.trim()}`;
        const diagram = await adapter.diagrams.getMetadata(req.params.diagramId);
        if (!diagram) {
          throw new NotFoundError('Diagram not found');
        }
        const ws = await adapter.workspaces.getById(diagram.workspaceId);
        if (!ws || ws.externalRef !== expectedRef) {
          throw new ForbiddenError('Diagram does not belong to this project workspace');
        }
        if (!diagram.thumbnailBlobId) {
          throw new NotFoundError('Diagram thumbnail not available');
        }
        const blob = await adapter.blobs.getBlob('assets', diagram.thumbnailBlobId);
        if (!blob) {
          throw new NotFoundError('Diagram thumbnail blob not found');
        }
        return reply
          .header('Content-Type', blob.contentType)
          .header('Cache-Control', 'private, max-age=300')
          .send(Buffer.from(blob.data));
      },
    );
  });
}
