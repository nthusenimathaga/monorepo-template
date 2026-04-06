import { Queue } from 'bullmq';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface TenantProvisionJobData {
  tenantId: string;
  externalOrgId: string;
  name: string;
  slug: string;
  region: string;
}

const tenantProvisionQueue = new Queue<TenantProvisionJobData>(
  'tenant-provision',
  {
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
  },
);

tenantProvisionQueue.on('error', (err) => {
  logger.error({ err }, 'Tenant provision queue error');
});

export async function addTenantProvisionJob(data: TenantProvisionJobData) {
  const job = await tenantProvisionQueue.add('provision', data, {
    jobId: `provision-${data.tenantId}`,
  });
  logger.info({ jobId: job.id, tenantId: data.tenantId }, 'Tenant provision job added');
  return job;
}

export { tenantProvisionQueue };
