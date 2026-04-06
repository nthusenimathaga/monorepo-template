import { Queue } from 'bullmq';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface SchemaMigrateJobData {
  targetVersion: number;
  tenantId?: string;
}

const schemaMigrateQueue = new Queue<SchemaMigrateJobData>('schema-migrate', {
  connection: {
    host: env.redis.host,
    port: env.redis.port,
    password: env.redis.password,
    db: env.redis.db,
  },
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: 'exponential',
      delay: 5000,
    },
    removeOnComplete: {
      count: 200,
      age: 7 * 24 * 60 * 60, // 7 days in seconds
    },
    removeOnFail: {
      count: 500,
    },
  },
});

schemaMigrateQueue.on('error', (err) => {
  logger.error({ err }, 'Schema migrate queue error');
});

export async function addSchemaMigrateJob(data: SchemaMigrateJobData) {
  const job = await schemaMigrateQueue.add('migrate', data);
  logger.info(
    { jobId: job.id, targetVersion: data.targetVersion, tenantId: data.tenantId },
    'Schema migrate job added',
  );
  return job;
}

export { schemaMigrateQueue };
