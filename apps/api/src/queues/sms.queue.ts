import { Queue } from 'bullmq';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface SmsSendJobData {
    to: string;
    templateKey: string;
    tenantId?: string;
    locale?: string;
    variables?: Record<string, string>;
}

const smsQueue = new Queue<SmsSendJobData>('sms-send', {
    connection: {
        host: env.redis.host,
        port: env.redis.port,
        password: env.redis.password,
        db: env.redis.db,
    },
    defaultJobOptions: {
        attempts: 5,
        backoff: {
            type: 'exponential',
            delay: 2000,
        },
        removeOnComplete: {
            count: 500,
            age: 7 * 24 * 60 * 60,
        },
        removeOnFail: {
            count: 1000,
        },
    },
});

smsQueue.on('error', (err) => {
    logger.error({ err }, 'SMS queue error');
});

export async function addSmsSendJob(data: SmsSendJobData) {
    const job = await smsQueue.add('send', data);
    logger.info({ jobId: job.id, to: data.to, templateKey: data.templateKey }, 'SMS send job added');
    return job;
}

export { smsQueue };
