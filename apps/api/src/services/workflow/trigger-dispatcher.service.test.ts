/**
 * Unit tests for `dispatchTriggerMessage`. Uses injected lookup fakes so
 * the dispatcher logic can be exercised without a real Drizzle client.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    dispatchTriggerMessage,
    type DispatcherTriggerRow,
    type DispatcherLookups,
} from './trigger-dispatcher.service.js';
import type { TenantDb } from '../../db/tenant/client.js';
import type { TriggerQueueMessage } from '@neon-monorepo/sqs';

const fakeDb = {} as unknown as TenantDb;
const now = new Date().toISOString();

function makeLookups(rows: DispatcherTriggerRow[], trigger: DispatcherTriggerRow | null): DispatcherLookups {
    return {
        findMatchingRecordTriggers: async () => rows,
        getWorkflowTrigger: async () => trigger,
    };
}

describe('dispatchTriggerMessage — record events', () => {
    const collectionId = '22222222-2222-4222-8222-222222222222';
    const workflowId = '11111111-1111-4111-8111-111111111111';
    const triggerId = '33333333-3333-4333-8333-333333333333';

    const recordCreatedMessage: TriggerQueueMessage = {
        tenantId: 'tenant-abc',
        outboxEventId: 'evt-1',
        kind: 'record',
        eventType: 'record.created',
        aggregateType: 'record',
        aggregateId: 'rec-1',
        payload: {
            recordId: 'rec-1',
            collectionId,
            values: { status: 'active', priority: 5 },
        },
        createdAt: now,
    };

    it('dispatches to matching trigger when filter passes', async () => {
        const lookups = makeLookups(
            [
                {
                    id: triggerId,
                    workflowId,
                    triggerType: 'record_created',
                    isEnabled: true,
                    collectionId,
                    fieldFilter: {
                        match: 'all',
                        rules: [{ field: 'status', op: 'eq', value: 'active' }],
                    },
                },
            ],
            null,
        );
        const calls: Array<{ workflowId: string; triggerType: string }> = [];
        const result = await dispatchTriggerMessage(fakeDb, recordCreatedMessage, {
            ...lookups,
            triggerWorkflow: async ({ workflowId: wfId, triggerType }) => {
                calls.push({ workflowId: wfId, triggerType });
                return { workflowRunId: 'run-1', stepCount: 1, status: 'pending' };
            },
        });

        assert.equal(result.dispatched, 1);
        assert.deepEqual(result.runIds, ['run-1']);
        assert.equal(calls.length, 1);
        assert.equal(calls[0]?.workflowId, workflowId);
    });

    it('skips trigger when fieldFilter does not match', async () => {
        const lookups = makeLookups(
            [
                {
                    id: triggerId,
                    workflowId,
                    triggerType: 'record_created',
                    isEnabled: true,
                    collectionId,
                    fieldFilter: {
                        match: 'all',
                        rules: [{ field: 'status', op: 'eq', value: 'archived' }],
                    },
                },
            ],
            null,
        );
        const result = await dispatchTriggerMessage(fakeDb, recordCreatedMessage, {
            ...lookups,
            triggerWorkflow: async () => {
                throw new Error('should not be called');
            },
        });

        assert.equal(result.dispatched, 0);
        assert.equal(result.skipped.length, 1);
        assert.equal(result.skipped[0]?.reason, 'FIELD_FILTER_MISMATCH');
    });

    it('skips when payload is missing collectionId', async () => {
        const lookups = makeLookups([], null);
        const bad: TriggerQueueMessage = {
            ...recordCreatedMessage,
            payload: { ...recordCreatedMessage.payload, collectionId: undefined as unknown as string },
        };
        const result = await dispatchTriggerMessage(fakeDb, bad, {
            ...lookups,
            triggerWorkflow: async () => {
                throw new Error('should not be called');
            },
        });
        assert.equal(result.dispatched, 0);
        assert.equal(result.skipped[0]?.reason, 'MISSING_COLLECTION_ID');
    });

    it('reports TRIGGER_ERROR when triggerWorkflow rejects', async () => {
        const lookups = makeLookups(
            [
                {
                    id: triggerId,
                    workflowId,
                    triggerType: 'record_created',
                    isEnabled: true,
                    collectionId,
                    fieldFilter: null,
                },
            ],
            null,
        );
        const result = await dispatchTriggerMessage(fakeDb, recordCreatedMessage, {
            ...lookups,
            triggerWorkflow: async () => {
                throw new Error('workflow unavailable');
            },
        });
        assert.equal(result.dispatched, 0);
        assert.equal(result.skipped.length, 1);
        assert.match(result.skipped[0]?.reason ?? '', /TRIGGER_ERROR:/);
    });
});

describe('dispatchTriggerMessage — cron events', () => {
    const workflowId = '11111111-1111-4111-8111-111111111111';
    const triggerId = '33333333-3333-4333-8333-333333333333';

    const cronMessage: TriggerQueueMessage = {
        tenantId: 'tenant-abc',
        outboxEventId: 'evt-cron',
        kind: 'cron',
        eventType: 'workflow.trigger',
        aggregateType: 'workflow',
        aggregateId: workflowId,
        payload: { triggerId, workflowId, kind: 'cron', tenantId: 'tenant-abc' },
        createdAt: now,
    };

    it('dispatches the referenced cron trigger', async () => {
        const lookups = makeLookups([], {
            id: triggerId,
            workflowId,
            triggerType: 'cron',
            isEnabled: true,
            collectionId: null,
            fieldFilter: null,
        });
        const calls: Array<{ triggerType: string }> = [];
        const result = await dispatchTriggerMessage(fakeDb, cronMessage, {
            ...lookups,
            triggerWorkflow: async ({ triggerType }) => {
                calls.push({ triggerType });
                return { workflowRunId: 'run-2', stepCount: 1, status: 'pending' };
            },
        });

        assert.equal(result.dispatched, 1);
        assert.deepEqual(result.runIds, ['run-2']);
        assert.equal(calls[0]?.triggerType, 'scheduled');
    });

    it('skips when trigger is disabled', async () => {
        const lookups = makeLookups([], {
            id: triggerId,
            workflowId,
            triggerType: 'cron',
            isEnabled: false,
            collectionId: null,
            fieldFilter: null,
        });
        const result = await dispatchTriggerMessage(fakeDb, cronMessage, {
            ...lookups,
            triggerWorkflow: async () => {
                throw new Error('should not be called');
            },
        });
        assert.equal(result.dispatched, 0);
        assert.equal(result.skipped[0]?.reason, 'TRIGGER_DISABLED_OR_MISMATCH');
    });

    it('skips when trigger not found', async () => {
        const lookups = makeLookups([], null);
        const result = await dispatchTriggerMessage(fakeDb, cronMessage, {
            ...lookups,
            triggerWorkflow: async () => {
                throw new Error('should not be called');
            },
        });
        assert.equal(result.dispatched, 0);
        assert.equal(result.skipped[0]?.reason, 'TRIGGER_NOT_FOUND');
    });
});

describe('dispatchTriggerMessage — webhook events', () => {
    const workflowId = '11111111-1111-4111-8111-111111111111';
    const triggerId = '33333333-3333-4333-8333-333333333333';

    const webhookMessage: TriggerQueueMessage = {
        tenantId: 'tenant-abc',
        outboxEventId: 'evt-webhook',
        kind: 'webhook',
        eventType: 'workflow.trigger',
        aggregateType: 'workflow_trigger',
        aggregateId: triggerId,
        payload: { triggerId, workflowId, body: { foo: 'bar' } },
        createdAt: now,
    };

    it('dispatches with triggerType webhook', async () => {
        const lookups = makeLookups([], {
            id: triggerId,
            workflowId,
            triggerType: 'webhook',
            isEnabled: true,
            collectionId: null,
            fieldFilter: null,
        });
        const calls: Array<{ triggerType: string; payload: Record<string, unknown> }> = [];
        const result = await dispatchTriggerMessage(fakeDb, webhookMessage, {
            ...lookups,
            triggerWorkflow: async ({ triggerType, payload }) => {
                calls.push({ triggerType, payload });
                return { workflowRunId: 'run-3', stepCount: 1, status: 'pending' };
            },
        });
        assert.equal(result.dispatched, 1);
        assert.equal(calls[0]?.triggerType, 'webhook');
        assert.deepEqual(calls[0]?.payload.body, { foo: 'bar' });
    });
});

describe('dispatchTriggerMessage — unknown kind', () => {
    it('returns skipped when kind is unknown', async () => {
        const bad = {
            tenantId: 'tenant-abc',
            outboxEventId: 'evt-x',
            kind: 'nope' as unknown,
            eventType: 'x',
            aggregateType: 'x',
            aggregateId: 'x',
            payload: {},
            createdAt: now,
        } as unknown as TriggerQueueMessage;

        const result = await dispatchTriggerMessage(fakeDb, bad, {
            triggerWorkflow: async () => {
                throw new Error('should not be called');
            },
        });
        assert.equal(result.dispatched, 0);
        assert.match(result.skipped[0]?.reason ?? '', /UNKNOWN_KIND/);
    });
});
