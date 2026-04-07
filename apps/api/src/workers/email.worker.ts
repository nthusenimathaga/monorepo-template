import { Worker, type Job } from 'bullmq';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import type { EmailSendJobData } from '../queues/email.queue.js';
import { sendTemplatedEmail } from '../services/email/email.service.js';

const worker = new Worker<EmailSendJobData>(
    'email-send',
    async (job: Job<EmailSendJobData>) => {
        const { to, templateKey, tenantId, locale, variables } = job.data;

        logger.info({ jobId: job.id, to, templateKey, tenantId }, 'Sending templated email');

        const providerMessageId = await sendTemplatedEmail({
            to,
            templateKey,
            tenantId,
            locale,
            variables,
        });

        logger.info(
            { jobId: job.id, to, templateKey, tenantId, providerMessageId },
            'Templated email sent',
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
        concurrency: 10,
    },
);

worker.on('completed', (job) => {
    logger.info({ jobId: job.id }, 'Email send job completed');
});

worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err }, 'Email send job failed');
});

const shutdown = async () => {
    logger.info('Shutting down email worker...');
    await worker.close();
    process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

logger.info('Email worker started');
