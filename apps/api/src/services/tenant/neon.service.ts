import { createApiClient } from '@neondatabase/api-client';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';

const neonApi = createApiClient({
  apiKey: env.neon.apiKey,
});

export async function createTenantProject(
  name: string,
  region = 'aws-eu-central-1',
): Promise<{
  projectId: string;
  connectionUri: string;
  host: string;
  dbName: string;
}> {
  const response = await neonApi.createProject({
    project: {
      name,
      region_id: region,
      pg_version: 17,
    },
  });

  const project = response.data.project;
  const connectionUris = response.data.connection_uris;

  if (!connectionUris || connectionUris.length === 0) {
    throw new Error(`No connection URIs returned for project ${project.id}`);
  }

  const connUri = connectionUris[0]!;

  logger.info(
    { projectId: project.id, region: project.region_id },
    'Neon tenant project created',
  );

  return {
    projectId: project.id,
    connectionUri: connUri.connection_uri,
    host: connUri.connection_parameters.host!,
    dbName: connUri.connection_parameters.database!,
  };
}

export async function deleteTenantProject(projectId: string): Promise<void> {
  await neonApi.deleteProject(projectId);
  logger.info({ projectId }, 'Neon tenant project deleted');
}

export async function getTenantProject(projectId: string) {
  const response = await neonApi.getProject(projectId);
  return response.data.project;
}
