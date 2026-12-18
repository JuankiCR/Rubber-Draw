import { ValidationError } from '@rubber-draw/domain';

export interface AppwriteTableIds {
  usersProfile: string;
  workspaces: string;
  workspaceMembers: string;
  projects: string;
  diagrams: string;
  diagramGrants: string;
  libraries: string;
}

export interface AppwriteAdapterConfig {
  endpoint: string;
  projectId: string;
  apiKey: string;
  databaseId: string;
  scenesBucketId: string;
  assetsBucketId: string;
  tables: AppwriteTableIds;
}

export const DEFAULT_APPWRITE_TABLES: AppwriteTableIds = {
  usersProfile: 'users_profile',
  workspaces: 'workspaces',
  workspaceMembers: 'workspace_members',
  projects: 'projects',
  diagrams: 'diagrams',
  diagramGrants: 'diagram_grants',
  libraries: 'libraries',
};

export function loadAppwriteConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): AppwriteAdapterConfig {
  const endpoint = env.APPWRITE_ENDPOINT?.trim();
  const projectId = env.APPWRITE_PROJECT_ID?.trim();
  const apiKey = env.APPWRITE_API_KEY?.trim();

  if (!endpoint || !projectId || !apiKey) {
    throw new ValidationError(
      'APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID, and APPWRITE_API_KEY are required for the Appwrite adapter',
      'APPWRITE_CONFIG_MISSING',
    );
  }

  return {
    endpoint,
    projectId,
    apiKey,
    databaseId: env.APPWRITE_DATABASE_ID?.trim() || 'rubber_draw',
    scenesBucketId: env.APPWRITE_BUCKET_SCENES_ID?.trim() || 'scenes',
    assetsBucketId: env.APPWRITE_BUCKET_ASSETS_ID?.trim() || 'assets',
    tables: { ...DEFAULT_APPWRITE_TABLES },
  };
}
