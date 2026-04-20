import { describe, it, before, after, afterEach } from 'node:test';
import assert from 'node:assert';
import { eq } from 'drizzle-orm';
import { tenantSchema } from '@neon-monorepo/db';
import {
    createTenantApiClient,
    registerTestUser,
    getTenantDbForTest,
    cleanupTenant,
    cleanupUser,
    type RegisteredTestUser,
} from '../fixtures/index.js';
import { readJson } from '../shared.js';
import { runPublisherTick } from '../../services/outbox/outbox-publisher.service.js';
import type { TriggerQueueMessage } from '@neon-monorepo/sqs';

/**
 * Outbox publisher integration — Phase 3.
 *
 * Covers the test gate in WORKFLOW_IMPLEMENTATION_PLAN.md Phase 3:
 *   - record write creates outbox row atomically
 *   - publisher sends queue message and marks row published
 *   - pending -> published transition
 *   - pending -> failed transition (after maxAttempts)
 *   - transient failure requeues to pending with incremented attempts
 */

const PROVISION_TIMEOUT = 180_000;
const TEST_TIMEOUT = 30_000;

async function clearAll(tenantId: string): Promise<void> {
    const db = await getTenantDbForTest(tenantId);
    await db.delete(tenantSchema.outboxEvents);
    await db.delete(tenantSchema.recordRelations);
    await db.delete(tenantSchema.recordValues);
    await db.delete(tenantSchema.records);
    await db.delete(tenantSchema.fields);
    await db.delete(tenantSchema.collections);
}

describe('Outbox Publisher — record write + publish lifecycle', () => {
    let ctx: RegisteredTestUser;
    let client: ReturnType<typeof createTenantApiClient>;

    before(async () => {
        ctx = await registerTestUser({
            name: 'Outbox Publisher',
            provisionTimeoutMs: PROVISION_TIMEOUT,
        });
        client = createTenantApiClient(ctx.accessToken, ctx.tenantContext.externalOrgId);
    });

    after(async () => {
        if (ctx?.user?.id) await cleanupUser(ctx.user.id);
        if (ctx?.tenantId) await cleanupTenant(ctx.tenantId);
    });

    afterEach(async () => {
        await clearAll(ctx.tenantId);
    });

    async function setupCollection(): Promise<string> {
        const col = await client.postRaw('/api/collections', { name: 'orders' });
        assert.strictEqual(col.status, 201);
        const colBody = await readJson<{ collection: { id: string } }>(col);
        const collectionId = colBody.collection.id;

        const field = await client.postRaw(`/api/collections/${collectionId}/fields`, {
            name: 'status',
            type: 'text',
            required: true,
        });
        assert.strictEqual(field.status, 201);

        return collectionId;
    }

    it(
        'record create writes outbox row atomically',
        { timeout: TEST_TIMEOUT },
        async () => {
            const collectionId = await setupCollection();

            const create = await client.postRaw(`/api/collections/${collectionId}/records`, {
                values: { status: 'new' },
            });
            assert.strictEqual(create.status, 201);
            const body = await readJson<{ record: { id: string } }>(create);
            const recordId = body.record.id;

            const db = await getTenantDbForTest(ctx.tenantId);
            const rows = await db
                .select()
                .from(tenantSchema.outboxEvents)
                .where(eq(tenantSchema.outboxEvents.aggregateId, recordId));

            assert.strictEqual(rows.length, 1, 'expected exactly one outbox row');
            const row = rows[0]!;
            assert.strictEqual(row.eventType, 'record.created');
            assert.strictEqual(row.aggregateType, 'record');
            assert.strictEqual(row.status, 'pending');
            assert.strictEqual(row.attempts, 0);
            const payload = row.payloadJson as {
                recordId: string;
                collectionId: string;
                values: { status: string };
            };
            assert.strictEqual(payload.recordId, recordId);
            assert.strictEqual(payload.collectionId, collectionId);
            assert.strictEqual(payload.values.status, 'new');
        },
    );

    it(
        'record update + delete each append an outbox row',
        { timeout: TEST_TIMEOUT },
        async () => {
            const collectionId = await setupCollection();

            const create = await client.postRaw(`/api/collections/${collectionId}/records`, {
                values: { status: 'new' },
            });
            const createdBody = await readJson<{ record: { id: string } }>(create);
            const recordId = createdBody.record.id;

            const put = await client.putRaw(
                `/api/collections/${collectionId}/records/${recordId}`,
                { values: { status: 'processing' } },
            );
            assert.strictEqual(put.status, 200);

            const del = await client.deleteRaw(
                `/api/collections/${collectionId}/records/${recordId}`,
            );
            assert.strictEqual(del.status, 204);

            const db = await getTenantDbForTest(ctx.tenantId);
            const rows = await db
                .select()
                .from(tenantSchema.outboxEvents)
                .where(eq(tenantSchema.outboxEvents.aggregateId, recordId));
            const types = rows.map((r) => r.eventType).sort();
            assert.deepStrictEqual(types, ['record.created', 'record.deleted', 'record.updated']);
        },
    );

    it(
        'publisher tick marks rows as published and captures trigger payload',
        { timeout: TEST_TIMEOUT },
        async () => {
            const collectionId = await setupCollection();
            const create = await client.postRaw(`/api/collections/${collectionId}/records`, {
                values: { status: 'new' },
            });
            const body = await readJson<{ record: { id: string } }>(create);
            const recordId = body.record.id;

            const db = await getTenantDbForTest(ctx.tenantId);
            const captured: TriggerQueueMessage[] = [];

            const result = await runPublisherTick(db, ctx.tenantId, {
                sendTrigger: async (m) => {
                    captured.push(m);
                },
                maxAttempts: 5,
                batchSize: 10,
            });

            assert.strictEqual(result.claimed, 1);
            assert.strictEqual(result.published, 1);
            assert.strictEqual(result.failed, 0);
            assert.strictEqual(captured.length, 1);
            assert.strictEqual(captured[0]!.kind, 'record');
            assert.strictEqual(captured[0]!.eventType, 'record.created');
            assert.strictEqual(captured[0]!.tenantId, ctx.tenantId);
            assert.strictEqual(captured[0]!.aggregateId, recordId);

            const rows = await db
                .select()
                .from(tenantSchema.outboxEvents)
                .where(eq(tenantSchema.outboxEvents.aggregateId, recordId));
            assert.strictEqual(rows[0]!.status, 'published');
            assert.ok(rows[0]!.publishedAt, 'publishedAt should be set');
            assert.strictEqual(rows[0]!.errorMessage, null);
        },
    );

    it(
        'publisher requeues to pending on transient failure and parks in failed after maxAttempts',
        { timeout: TEST_TIMEOUT },
        async () => {
            const collectionId = await setupCollection();
            await client.postRaw(`/api/collections/${collectionId}/records`, {
                values: { status: 'new' },
            });

            const db = await getTenantDbForTest(ctx.tenantId);

            const fail = async () => {
                throw new Error('simulated SQS outage');
            };

            // Run 3 failing ticks with maxAttempts=3 — third tick should park as failed.
            const t1 = await runPublisherTick(db, ctx.tenantId, {
                sendTrigger: fail,
                maxAttempts: 3,
                batchSize: 10,
            });
            assert.strictEqual(t1.claimed, 1);
            assert.strictEqual(t1.published, 0);
            assert.strictEqual(t1.failed, 0, 'first failure should requeue to pending');

            let afterTick1 = await db
                .select()
                .from(tenantSchema.outboxEvents);
            assert.strictEqual(afterTick1[0]!.status, 'pending');
            assert.strictEqual(afterTick1[0]!.attempts, 1);
            assert.match(afterTick1[0]!.errorMessage ?? '', /simulated SQS outage/);

            const t2 = await runPublisherTick(db, ctx.tenantId, {
                sendTrigger: fail,
                maxAttempts: 3,
                batchSize: 10,
            });
            assert.strictEqual(t2.claimed, 1);
            assert.strictEqual(t2.failed, 0, 'second failure still retryable');

            const afterTick2 = await db
                .select()
                .from(tenantSchema.outboxEvents);
            assert.strictEqual(afterTick2[0]!.status, 'pending');
            assert.strictEqual(afterTick2[0]!.attempts, 2);

            // Third tick: attempts becomes 3 (>= maxAttempts), so parked as failed.
            const t3 = await runPublisherTick(db, ctx.tenantId, {
                sendTrigger: fail,
                maxAttempts: 3,
                batchSize: 10,
            });
            assert.strictEqual(t3.claimed, 1);
            assert.strictEqual(t3.failed, 1, 'third failure should park as failed');

            const afterTick3 = await db
                .select()
                .from(tenantSchema.outboxEvents);
            assert.strictEqual(afterTick3[0]!.status, 'failed');
            assert.strictEqual(afterTick3[0]!.attempts, 3);
        },
    );

    it(
        'publisher no-ops when no pending rows exist',
        { timeout: TEST_TIMEOUT },
        async () => {
            const db = await getTenantDbForTest(ctx.tenantId);
            const result = await runPublisherTick(db, ctx.tenantId, {
                sendTrigger: async () => {
                    throw new Error('should not be called');
                },
                maxAttempts: 5,
                batchSize: 10,
            });
            assert.deepStrictEqual(result, { claimed: 0, published: 0, failed: 0 });
        },
    );
});
