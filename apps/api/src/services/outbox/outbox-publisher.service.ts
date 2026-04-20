import { eq, sql } from 'drizzle-orm';
import { tenantSchema } from '@neon-monorepo/db';
import type { TenantDb } from '../../db/tenant/client.js';
import type { TriggerQueueMessage, TriggerMessageKind } from '@neon-monorepo/sqs';

type OutboxRow = typeof tenantSchema.outboxEvents.$inferSelect;

export interface PublisherResult {
    claimed: number;
    published: number;
    failed: number;
}

export interface PublisherDeps {
    /** Publish a single trigger message. Throws to force a retry. */
    sendTrigger: (message: TriggerQueueMessage) => Promise<void>;
    /** Max attempts before parking a row in status='failed'. */
    maxAttempts: number;
    /** Max rows claimed per tick. */
    batchSize: number;
    logger?: {
        info?: (...a: unknown[]) => void;
        warn?: (...a: unknown[]) => void;
        error?: (...a: unknown[]) => void;
    };
    now?: () => Date;
}

/**
 * Map an outbox row to a trigger-queue message. Normalises `kind` so the
 * downstream dispatcher can route without parsing the body.
 */
export function toTriggerMessage(row: OutboxRow, tenantId: string): TriggerQueueMessage {
    let kind: TriggerMessageKind;
    switch (row.eventType) {
        case 'record.created':
        case 'record.updated':
        case 'record.deleted':
            kind = 'record';
            break;
        case 'workflow.trigger': {
            const payloadKind = (row.payloadJson as { kind?: string } | null)?.kind;
            kind = payloadKind === 'cron' ? 'cron' : 'webhook';
            break;
        }
        default:
            kind = 'webhook';
    }

    return {
        tenantId,
        outboxEventId: row.id,
        kind,
        eventType: row.eventType as TriggerQueueMessage['eventType'],
        aggregateType: row.aggregateType,
        aggregateId: row.aggregateId,
        payload: (row.payloadJson as Record<string, unknown> | null) ?? {},
        createdAt: row.createdAt.toISOString(),
    };
}

/**
 * Run one publisher tick for one tenant.
 *
 * Concurrency model:
 *   - Claiming is done by a single-statement CTE UPDATE that uses
 *     `FOR UPDATE SKIP LOCKED`. Concurrent publishers never double-claim.
 *   - Publishing (SQS SendMessage) happens outside a DB transaction; each
 *     row is marked `published` on success or requeued to `pending` (or
 *     parked in `failed` past `maxAttempts`) on error.
 *   - Delivery is at-least-once: a crash between SQS send and the DB mark
 *     can re-publish on the next tick.
 *
 * This approach works on the Neon HTTP driver where each statement is a
 * separate connection — session advisory locks would not persist across
 * statements.
 */
export async function runPublisherTick(
    db: TenantDb,
    tenantId: string,
    deps: PublisherDeps,
): Promise<PublisherResult> {
    const { sendTrigger, maxAttempts, batchSize } = deps;
    const logger = deps.logger;
    const now = deps.now ?? (() => new Date());

    const claimedRaw = await db.execute(sql`
        WITH claimed AS (
            SELECT id
            FROM ${tenantSchema.outboxEvents}
            WHERE status = 'pending'
            ORDER BY created_at ASC
            LIMIT ${batchSize}
            FOR UPDATE SKIP LOCKED
        )
        UPDATE ${tenantSchema.outboxEvents} AS o
        SET attempts = o.attempts + 1
        FROM claimed c
        WHERE o.id = c.id
        RETURNING o.*
    `);

    const rows = normaliseOutboxRows(claimedRaw);
    if (rows.length === 0) {
        return { claimed: 0, published: 0, failed: 0 };
    }

    let published = 0;
    let failed = 0;

    for (const row of rows) {
        try {
            await sendTrigger(toTriggerMessage(row, tenantId));

            await db
                .update(tenantSchema.outboxEvents)
                .set({
                    status: 'published',
                    publishedAt: now(),
                    errorMessage: null,
                })
                .where(eq(tenantSchema.outboxEvents.id, row.id));
            published += 1;
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            const parkAsFailed = row.attempts >= maxAttempts;
            await db
                .update(tenantSchema.outboxEvents)
                .set({
                    status: parkAsFailed ? 'failed' : 'pending',
                    errorMessage: message.slice(0, 500),
                })
                .where(eq(tenantSchema.outboxEvents.id, row.id));
            if (parkAsFailed) failed += 1;
            logger?.warn?.(
                {
                    outboxEventId: row.id,
                    tenantId,
                    attempts: row.attempts,
                    parkAsFailed,
                    err: message,
                },
                'Outbox publish failed',
            );
        }
    }

    return { claimed: rows.length, published, failed };
}

// --- helpers ---

function normaliseOutboxRows(result: unknown): OutboxRow[] {
    const rows = getRowsArray(result);
    return rows.map((r) => {
        const obj = r as Record<string, unknown>;
        return {
            id: String(obj['id']),
            eventType: String(obj['event_type'] ?? obj['eventType']),
            aggregateType: String(obj['aggregate_type'] ?? obj['aggregateType']),
            aggregateId: String(obj['aggregate_id'] ?? obj['aggregateId']),
            payloadJson: (obj['payload_json'] ?? obj['payloadJson']) as OutboxRow['payloadJson'],
            status: (obj['status'] ?? 'pending') as OutboxRow['status'],
            attempts: Number(obj['attempts'] ?? 0),
            errorMessage: (obj['error_message'] ?? obj['errorMessage'] ?? null) as string | null,
            createdAt: coerceDate(obj['created_at'] ?? obj['createdAt']),
            publishedAt: coerceNullableDate(obj['published_at'] ?? obj['publishedAt']),
        } satisfies OutboxRow;
    });
}

function getRowsArray(result: unknown): unknown[] {
    if (Array.isArray(result)) return result;
    if (result && typeof result === 'object' && Array.isArray((result as { rows?: unknown[] }).rows)) {
        return (result as { rows: unknown[] }).rows;
    }
    return [];
}

function coerceDate(v: unknown): Date {
    if (v instanceof Date) return v;
    if (typeof v === 'string' || typeof v === 'number') return new Date(v);
    return new Date();
}

function coerceNullableDate(v: unknown): Date | null {
    if (v === null || v === undefined) return null;
    return coerceDate(v);
}

// Exported for unit testing.
export const __test__ = { normaliseOutboxRows };
