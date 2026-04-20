/**
 * Workflow Trigger Dispatcher Worker (Phase 5).
 *
 * Long-polls the dedicated SQS trigger queue, resolves the tenant DB for
 * each message, and hands the message to `dispatchTriggerMessage`, which
 * fans out to one or more workflow runs depending on the message kind.
 *
 * This worker lives in apps/api (like the outbox publisher) because it
 * needs the control DB to resolve tenant → connection string, and because
 * it calls `triggerWorkflow` which is already in the api codebase.
 */

import { eq } from 'drizzle-orm';
import { getTenantDb, controlSchema } from '@neon-monorepo/db';
import {
    receiveTriggerMessages,
    deleteTriggerMessage,
    type ReceivedTriggerMessage,
} from '@neon-monorepo/sqs';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { controlDb } from '../db/control/client.js';
import { decrypt } from '../utils/encryption.js';
import { dispatchTriggerMessage } from '../services/workflow/trigger-dispatcher.service.js';
import { triggerWorkflow } from '../services/workflow/workflow-trigger.service.js';

// Short-lived cache keyed by tenantId → decrypted connection string. The
// tenantDb helper further memoises the Drizzle client per connection
// string. Cache TTL is intentionally small so tenant rotation/soft-deletes
// propagate quickly.
const connStringCache = new Map<string, { value: string; expiresAt: number }>();
const CONN_STRING_TTL_MS = 60_000;

async function resolveTenantConnString(tenantId: string): Promise<string | null> {
    const now = Date.now();
    const cached = connStringCache.get(tenantId);
    if (cached && cached.expiresAt > now) return cached.value;

    const [row] = await controlDb
        .select({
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
        .where(eq(controlSchema.tenantProjects.tenantId, tenantId))
        .limit(1);

    if (!row || row.status !== 'active' || !row.encryptedConnString || !row.connStringIv || !row.connStringTag) return null;

    let plaintext: string;
    try {
        plaintext = decrypt(row.encryptedConnString, row.connStringIv, row.connStringTag);
    } catch (err) {
        logger.error(
            { tenantId, err: err instanceof Error ? err.message : String(err) },
            'Failed to decrypt tenant connection string',
        );
        return null;
    }

    connStringCache.set(tenantId, { value: plaintext, expiresAt: now + CONN_STRING_TTL_MS });
    return plaintext;
}

async function handleMessage(m: ReceivedTriggerMessage): Promise<boolean> {
    const { body } = m;
    const connString = await resolveTenantConnString(body.tenantId);
    if (!connString) {
        logger.warn(
            { tenantId: body.tenantId, messageId: m.messageId },
            'Dropping trigger message: tenant not found or inactive',
        );
        // Return true so the message is deleted — the tenant is gone.
        return true;
    }

    const tenantDb = getTenantDb(connString, body.tenantId);
    try {
        const result = await dispatchTriggerMessage(tenantDb, body, {
            triggerWorkflow: ({ tenantDb: db, tenantId, workflowId, triggerType, payload }) =>
                triggerWorkflow({
                    tenantDb: db,
                    tenantId,
                    workflowId,
                    triggerType,
                    payload,
                }),
            logger,
        });
        logger.info(
            {
                tenantId: body.tenantId,
                kind: body.kind,
                eventType: body.eventType,
                dispatched: result.dispatched,
                skipped: result.skipped.length,
                messageId: m.messageId,
            },
            'Trigger dispatched',
        );
        return true;
    } catch (err) {
        logger.error(
            {
                tenantId: body.tenantId,
                messageId: m.messageId,
                err: err instanceof Error ? err.message : String(err),
            },
            'Trigger dispatch threw — message will return to queue',
        );
        return false;
    }
}

async function runPollLoop(signal: AbortSignal): Promise<void> {
    const queueUrl = env.sqs.triggerQueueUrl;
    if (!queueUrl) {
        logger.error('SQS_WORKFLOW_TRIGGER_QUEUE_URL is not set — dispatcher will not start');
        return;
    }

    while (!signal.aborted) {
        let batch: ReceivedTriggerMessage[];
        try {
            batch = await receiveTriggerMessages({
                queueUrl,
                maxMessages: env.triggerDispatcher.batchSize,
                waitTimeSeconds: env.triggerDispatcher.waitTimeSeconds,
            });
        } catch (err) {
            logger.error(
                { err: err instanceof Error ? err.message : String(err) },
                'Failed to receive trigger messages',
            );
            await sleep(env.triggerDispatcher.idleIntervalMs, signal);
            continue;
        }

        if (batch.length === 0) {
            // The long-poll already waited; a tiny idle gap here protects
            // against hot spinning if waitTimeSeconds is set to 0.
            await sleep(env.triggerDispatcher.idleIntervalMs, signal);
            continue;
        }

        await Promise.all(
            batch.map(async (m) => {
                const ok = await handleMessage(m);
                if (!ok) return;
                try {
                    await deleteTriggerMessage(queueUrl, m.receiptHandle);
                } catch (err) {
                    logger.warn(
                        {
                            messageId: m.messageId,
                            err: err instanceof Error ? err.message : String(err),
                        },
                        'Failed to delete trigger message — it will be redelivered',
                    );
                }
            }),
        );
    }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve) => {
        const t = setTimeout(resolve, ms);
        signal.addEventListener(
            'abort',
            () => {
                clearTimeout(t);
                resolve();
            },
            { once: true },
        );
    });
}

async function main(): Promise<void> {
    const controller = new AbortController();
    const shutdown = (sig: string) => {
        logger.info({ sig }, 'Trigger dispatcher: shutting down');
        controller.abort();
    };
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));

    logger.info(
        {
            queueUrl: env.sqs.triggerQueueUrl,
            batchSize: env.triggerDispatcher.batchSize,
            waitTimeSeconds: env.triggerDispatcher.waitTimeSeconds,
        },
        'Trigger dispatcher: starting',
    );

    await runPollLoop(controller.signal);
    logger.info('Trigger dispatcher: stopped');
}

main().catch((err) => {
    logger.error({ err: err instanceof Error ? err.message : String(err) }, 'Trigger dispatcher crashed');
    process.exit(1);
});
