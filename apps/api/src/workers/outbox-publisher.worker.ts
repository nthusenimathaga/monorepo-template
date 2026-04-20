/**
 * Outbox Publisher Worker
 *
 * Polls each active tenant's `outbox_events` table, claims pending rows
 * with `FOR UPDATE SKIP LOCKED`, and publishes each one onto the dedicated
 * SQS trigger queue. Delivery is at-least-once.
 *
 * Runs as its own process so outbox fan-out is isolated from the API
 * request path and from the workflow execution worker.
 */

import { eq, and, isNotNull } from 'drizzle-orm';
import { sendTriggerMessage } from '@neon-monorepo/sqs';
import { getTenantDb, controlSchema } from '@neon-monorepo/db';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { controlDb } from '../db/control/client.js';
import { decrypt } from '../utils/encryption.js';
import { runPublisherTick } from '../services/outbox/outbox-publisher.service.js';

interface ActiveTenant {
    tenantId: string;
    connString: string;
}

async function listActiveTenants(): Promise<ActiveTenant[]> {
    const rows = await controlDb
        .select({
            tenantId: controlSchema.tenantProjects.tenantId,
            encryptedConnString: controlSchema.tenantProjects.encryptedConnString,
            connStringIv: controlSchema.tenantProjects.connStringIv,
            connStringTag: controlSchema.tenantProjects.connStringTag,
            status: controlSchema.tenants.status,
        })
        .from(controlSchema.tenantProjects)
        .innerJoin(
            controlSchema.tenants,
            eq(controlSchema.tenants.id, controlSchema.tenantProjects.tenantId),
        )
        .where(
            and(
                isNotNull(controlSchema.tenantProjects.encryptedConnString),
                isNotNull(controlSchema.tenantProjects.connStringIv),
                isNotNull(controlSchema.tenantProjects.connStringTag),
                eq(controlSchema.tenants.status, 'active'),
            ),
        );

    const out: ActiveTenant[] = [];
    for (const r of rows) {
        if (!r.encryptedConnString || !r.connStringIv || !r.connStringTag) continue;
        try {
            const connString = decrypt(r.encryptedConnString, r.connStringIv, r.connStringTag);
            out.push({ tenantId: r.tenantId, connString });
        } catch (err) {
            logger.error({ err, tenantId: r.tenantId }, 'Failed to decrypt tenant conn string');
        }
    }
    return out;
}

async function runTickForTenant(tenant: ActiveTenant): Promise<void> {
    const db = getTenantDb(tenant.connString, tenant.tenantId);
    try {
        const result = await runPublisherTick(db, tenant.tenantId, {
            sendTrigger: async (message) => {
                if (!env.sqs.triggerQueueUrl) {
                    throw new Error('SQS_WORKFLOW_TRIGGER_QUEUE_URL is not configured');
                }
                await sendTriggerMessage(message, env.sqs.triggerQueueUrl);
            },
            maxAttempts: env.outboxPublisher.maxAttempts,
            batchSize: env.outboxPublisher.batchSize,
            logger,
        });

        if (result.claimed > 0) {
            logger.info(
                {
                    tenantId: tenant.tenantId,
                    claimed: result.claimed,
                    published: result.published,
                    failed: result.failed,
                },
                'Outbox publisher tick',
            );
        }
    } catch (err) {
        logger.error({ err, tenantId: tenant.tenantId }, 'Outbox publisher tick failed');
    }
}

let shuttingDown = false;

async function main() {
    logger.info(
        {
            pollIntervalMs: env.outboxPublisher.pollIntervalMs,
            batchSize: env.outboxPublisher.batchSize,
            maxAttempts: env.outboxPublisher.maxAttempts,
            triggerQueueConfigured: Boolean(env.sqs.triggerQueueUrl),
        },
        'Outbox publisher worker starting',
    );

    if (!env.sqs.triggerQueueUrl) {
        logger.warn(
            'SQS_WORKFLOW_TRIGGER_QUEUE_URL is not set. Publisher will mark rows failed on attempt.',
        );
    }

    while (!shuttingDown) {
        const tickStart = Date.now();
        try {
            const tenants = await listActiveTenants();
            if (tenants.length > 0) {
                // Run tenants in parallel; each tenant's SKIP LOCKED claim is independent.
                await Promise.all(tenants.map((t) => runTickForTenant(t)));
            }
        } catch (err) {
            logger.error({ err }, 'Outbox publisher main loop error');
        }

        const elapsed = Date.now() - tickStart;
        const wait = Math.max(0, env.outboxPublisher.pollIntervalMs - elapsed);
        await sleep(wait);
    }

    logger.info('Outbox publisher worker stopped');
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function initiateShutdown(signal: string) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Outbox publisher received shutdown signal');
    // Give the current tick a moment, then exit.
    setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGTERM', () => initiateShutdown('SIGTERM'));
process.on('SIGINT', () => initiateShutdown('SIGINT'));

main().catch((err) => {
    logger.error({ err }, 'Outbox publisher fatal error');
    process.exit(1);
});
