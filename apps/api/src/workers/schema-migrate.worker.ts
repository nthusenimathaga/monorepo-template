import { Worker, type Job } from 'bullmq';
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { migrate } from 'drizzle-orm/neon-http/migrator';
import { eq, ne } from 'drizzle-orm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { controlDb } from '../db/control/client.js';
import { tenants, tenantProjects, tenantEvents } from '../db/control/schema.js';
import { decrypt } from '../utils/encryption.js';
import { invalidateTenantDb } from '../db/tenant/client.js';
import type { SchemaMigrateJobData } from '../queues/schema-migrate.queue.js';

const MIGRATION_CONCURRENCY = 5;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const tenantMigrationsFolder = path.resolve(__dirname, '../../drizzle/tenant');

interface MigrateResult {
  tenantId: string;
  success: boolean;
  error?: string;
}

async function migrateTenant(
  tenantId: string,
  encryptedConnString: string,
  connStringIv: string,
  connStringTag: string,
  targetVersion: number,
): Promise<MigrateResult> {
  try {
    // Decrypt connection string
    const connString = decrypt(encryptedConnString, connStringIv, connStringTag);

    // Run drizzle migrations
    const tenantSql = neon(connString);
    const tenantDb = drizzle(tenantSql);
    await migrate(tenantDb, { migrationsFolder: tenantMigrationsFolder });

    // Update schema version
    await controlDb
      .update(tenantProjects)
      .set({ schemaVersion: targetVersion })
      .where(eq(tenantProjects.tenantId, tenantId));

    // Log event
    await controlDb.insert(tenantEvents).values({
      tenantId,
      event: 'migrated',
      metadata: JSON.stringify({ targetVersion }),
    });

    // Invalidate cached tenant DB
    invalidateTenantDb(tenantId);

    logger.info({ tenantId, targetVersion }, 'Tenant migrated');

    return { tenantId, success: true };
  } catch (err) {
    logger.error({ err, tenantId }, 'Failed to migrate tenant');

    // Set tenant status to migration_pending
    await controlDb
      .update(tenants)
      .set({ status: 'migration_pending', updatedAt: new Date() })
      .where(eq(tenants.id, tenantId));

    return {
      tenantId,
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

const worker = new Worker<SchemaMigrateJobData>(
  'schema-migrate',
  async (job: Job<SchemaMigrateJobData>) => {
    const { targetVersion, tenantId } = job.data;

    logger.info({ targetVersion, tenantId }, 'Starting schema migration');

    let tenantsToMigrate: Array<{
      tenantId: string;
      neonProjectId: string | null;
      encryptedConnString: string | null;
      connStringIv: string | null;
      connStringTag: string | null;
    }>;

    if (tenantId) {
      // Migrate specific tenant
      const project = await controlDb.query.tenantProjects.findFirst({
        where: eq(tenantProjects.tenantId, tenantId),
      });

      if (!project) {
        throw new Error(`No project found for tenant ${tenantId}`);
      }

      tenantsToMigrate = [
        {
          tenantId,
          neonProjectId: project.neonProjectId,
          encryptedConnString: project.encryptedConnString,
          connStringIv: project.connStringIv,
          connStringTag: project.connStringTag,
        },
      ];
    } else {
      // Migrate all non-deleted tenants
      const allTenants = await controlDb
        .select({
          tenantId: tenants.id,
          neonProjectId: tenantProjects.neonProjectId,
          encryptedConnString: tenantProjects.encryptedConnString,
          connStringIv: tenantProjects.connStringIv,
          connStringTag: tenantProjects.connStringTag,
        })
        .from(tenants)
        .innerJoin(tenantProjects, eq(tenants.id, tenantProjects.tenantId))
        .where(ne(tenants.status, 'deleted'));

      tenantsToMigrate = allTenants;
    }

    const total = tenantsToMigrate.length;
    let succeeded = 0;
    let failed = 0;
    const results: MigrateResult[] = [];

    // Process in batches
    for (let i = 0; i < tenantsToMigrate.length; i += MIGRATION_CONCURRENCY) {
      const batch = tenantsToMigrate.slice(i, i + MIGRATION_CONCURRENCY);

      const batchResults = await Promise.all(
        batch.map((t) => {
          if (!t.encryptedConnString || !t.connStringIv || !t.connStringTag) {
            return Promise.resolve({
              tenantId: t.tenantId,
              success: false,
              error: 'Missing encrypted connection string',
            } as MigrateResult);
          }

          return migrateTenant(
            t.tenantId,
            t.encryptedConnString,
            t.connStringIv,
            t.connStringTag,
            targetVersion,
          );
        }),
      );

      for (const result of batchResults) {
        results.push(result);
        if (result.success) {
          succeeded++;
        } else {
          failed++;
        }
      }

      // Report progress per batch
      const progress = Math.round(((i + batch.length) / total) * 100);
      await job.updateProgress(progress);

      logger.info(
        { batch: Math.floor(i / MIGRATION_CONCURRENCY) + 1, succeeded, failed },
        'Migration batch complete',
      );
    }

    logger.info({ total, succeeded, failed }, 'Schema migration complete');

    return { total, succeeded, failed, results };
  },
  {
    connection: {
      host: env.redis.host,
      port: env.redis.port,
      password: env.redis.password,
      db: env.redis.db,
    },
    concurrency: 1,
  },
);

worker.on('completed', (job) => {
  logger.info({ jobId: job.id }, 'Schema migrate job completed');
});

worker.on('failed', (job, err) => {
  logger.error({ jobId: job?.id, err }, 'Schema migrate job failed');
});

// Graceful shutdown
const shutdown = async () => {
  logger.info('Shutting down schema migrate worker...');
  await worker.close();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

logger.info('Schema migrate worker started');
