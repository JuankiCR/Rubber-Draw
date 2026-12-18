import type { BackendAdapter, User, Workspace } from '@rubber-draw/domain';
import type { ServerConfig } from './config.js';

export async function ensurePersonalWorkspace(
  adapter: BackendAdapter,
  user: User,
): Promise<Workspace> {
  const existing = await adapter.workspaces.listForUser(user.id);
  const personal = existing.find((w) => w.kind === 'personal' && w.ownerUserId === user.id);
  if (personal) return personal;
  return adapter.workspaces.create({
    name: 'Personal',
    kind: 'personal',
    ownerUserId: user.id,
  });
}

export async function bootstrapServer(
  adapter: BackendAdapter,
  config: ServerConfig,
): Promise<User | null> {
  const email = config.bootstrapAdminEmail?.trim();
  const password = config.bootstrapAdminPassword;
  if (!email || !password) {
    return null;
  }

  let admin = await adapter.adminUsers.getUserByEmail(email);
  if (!admin) {
    admin = await adapter.adminUsers.createUser({
      email,
      password,
      displayName: 'Administrator',
      role: 'admin',
      status: 'active',
    });
  } else {
    if (admin.role !== 'admin') {
      admin = await adapter.adminUsers.setUserRole(admin.id, 'admin');
    }
    if (admin.status !== 'active') {
      admin = await adapter.adminUsers.setUserStatus(admin.id, 'active');
    }
  }

  await ensurePersonalWorkspace(adapter, admin);
  return admin;
}
