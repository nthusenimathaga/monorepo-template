import { Queue } from 'bullmq';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface EmailSendJobData {
    to: string;
    templateKey: string;
    tenantId?: string;
    locale?: string;
    variables?: Record<string, string>;
}

const emailQueue = new Queue<EmailSendJobData>('email-send', {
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

emailQueue.on('error', (err) => {
    logger.error({ err }, 'Email queue error');
});

export async function addEmailSendJob(data: EmailSendJobData) {
    const job = await emailQueue.add('send', data);
    logger.info({ jobId: job.id, to: data.to, templateKey: data.templateKey }, 'Email send job added');
    return job;
}

export { emailQueue };
