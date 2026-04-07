import { Worker, type Job } from 'bullmq';
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { migrate } from 'drizzle-orm/neon-http/migrator';
import { eq } from 'drizzle-orm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { controlDb } from '../db/control/client.js';
import { tenants, tenantProjects, tenantEvents } from '../db/control/schema.js';
import { createTenantProject } from '../services/tenant/neon.service.js';
import { encrypt } from '../utils/encryption.js';
import type { TenantProvisionJobData } from '../queues/tenant-provision.queue.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const tenantMigrationsFolder = path.resolve(__dirname, '../../drizzle/tenant');

const worker = new Worker<TenantProvisionJobData>(
  'tenant-provision',
  async (job: Job<TenantProvisionJobData>) => {
    const { tenantId, name, region } = job.data;

    logger.info({ tenantId, jobId: job.id }, 'Starting tenant provisioning');

    const existingProject = await controlDb.query.tenantProjects.findFirst({
      where: eq(tenantProjects.tenantId, tenantId),
    });

    if (
      existingProject?.neonProjectId &&
      existingProject.encryptedConnString &&
      existingProject.connStringIv &&
      existingProject.connStringTag
    ) {
      await controlDb
        .update(tenants)
        .set({ status: 'active', updatedAt: new Date() })
        .where(eq(tenants.id, tenantId));

      logger.info(
        { tenantId, projectId: existingProject.neonProjectId, jobId: job.id },
        'Tenant already provisioned, skipping duplicate create',
      );

      return { tenantId, projectId: existingProject.neonProjectId };
    }

    // Step 1 (10%): Create Neon project
    let neonProject: Awaited<ReturnType<typeof createTenantProject>>;
    try {
      neonProject = await createTenantProject(name, region);
      await job.updateProgress(10);
    } catch (err) {
      logger.error({ err, tenantId }, 'Failed to create Neon project');
      await controlDb
        .update(tenants)
        .set({ status: 'migration_pending', updatedAt: new Date() })
        .where(eq(tenants.id, tenantId));
      throw err;
    }

    // Step 2 (40%): Run drizzle migrations on the new tenant DB
    try {
      const tenantSql = neon(neonProject.connectionUri);
      const tenantDb = drizzle(tenantSql);
      await migrate(tenantDb, { migrationsFolder: tenantMigrationsFolder });
      await job.updateProgress(40);
    } catch (err) {
      logger.error({ err, tenantId }, 'Failed to run tenant migrations');
      await controlDb
        .update(tenants)
        .set({ status: 'migration_pending', updatedAt: new Date() })
        .where(eq(tenants.id, tenantId));
      throw err;
    }

    // Step 3 (70%): Encrypt connection string and insert into tenant_projects
    const { encrypted, iv, tag } = encrypt(neonProject.connectionUri);
    await controlDb
      .insert(tenantProjects)
      .values({
        tenantId,
        neonProjectId: neonProject.projectId,
        encryptedConnString: encrypted,
        connStringIv: iv,
        connStringTag: tag,
        schemaVersion: 1,
      })
      .onConflictDoUpdate({
        target: tenantProjects.tenantId,
        set: {
          neonProjectId: neonProject.projectId,
          encryptedConnString: encrypted,
          connStringIv: iv,
          connStringTag: tag,
          schemaVersion: 1,
        },
      });
    await job.updateProgress(70);

    // Step 4 (85%): Update tenant status to "active"
    await controlDb
      .update(tenants)
      .set({ status: 'active', updatedAt: new Date() })
      .where(eq(tenants.id, tenantId));
    await job.updateProgress(85);

    // Step 5 (100%): Log a "provisioned" event
    await controlDb.insert(tenantEvents).values({
      tenantId,
      event: 'provisioned',
      metadata: JSON.stringify({
        neonProjectId: neonProject.projectId,
        host: neonProject.host,
        dbName: neonProject.dbName,
      }),
    });
    await job.updateProgress(100);

    logger.info({ tenantId, projectId: neonProject.projectId }, 'Tenant provisioned');

    return { tenantId, projectId: neonProject.projectId };
  },
  {
    connection: {
      host: env.redis.host,
      port: env.redis.port,
      password: env.redis.password,
      db: env.redis.db,
    },
    concurrency: 3,
  },
);

worker.on('completed', (job) => {
  logger.info({ jobId: job.id }, 'Tenant provision job completed');
});

worker.on('failed', (job, err) => {
  logger.error({ jobId: job?.id, err }, 'Tenant provision job failed');
});

// Graceful shutdown
const shutdown = async () => {
  logger.info('Shutting down tenant provision worker...');
  await worker.close();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

logger.info('Tenant provision worker started');
