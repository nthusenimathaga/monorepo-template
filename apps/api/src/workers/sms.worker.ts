import { Worker, type Job } from 'bullmq';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import type { SmsSendJobData } from '../queues/sms.queue.js';
import { sendTemplatedSms } from '../services/sms/sms.service.js';

const worker = new Worker<SmsSendJobData>(
    'sms-send',
    async (job: Job<SmsSendJobData>) => {
        const { to, templateKey, tenantId, locale, variables } = job.data;

        logger.info({ jobId: job.id, to, templateKey, tenantId }, 'Sending templated SMS');

        const providerMessageId = await sendTemplatedSms({
            to,
            templateKey,
            tenantId,
            locale,
            variables,
        });

        logger.info(
            { jobId: job.id, to, templateKey, tenantId, providerMessageId },
            'Templated SMS sent',
        );

        return {
            to,
            templateKey,
            tenantId,
            providerMessageId,
        };
    },
    {
        connection: {
            host: env.redis.host,
            port: env.redis.port,
            password: env.redis.password,
            db: env.redis.db,
        },
        concurrency: 20,
    },
);

worker.on('completed', (job) => {
    logger.info({ jobId: job.id }, 'SMS send job completed');
});

worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err }, 'SMS send job failed');
});

const shutdown = async () => {
    logger.info('Shutting down SMS worker...');
    await worker.close();
    process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

logger.info('SMS worker started');
