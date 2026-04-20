import { describe, it } from 'node:test';
import assert from 'node:assert';
import { toTriggerMessage } from './outbox-publisher.service.js';

describe('outbox-publisher.toTriggerMessage', () => {
    const baseRow = {
        id: '11111111-1111-1111-1111-111111111111',
        aggregateType: 'record',
        aggregateId: '22222222-2222-2222-2222-222222222222',
        status: 'pending' as const,
        attempts: 0,
        errorMessage: null,
        createdAt: new Date('2026-04-19T10:00:00Z'),
        publishedAt: null,
    };

    it('maps record.created to kind=record', () => {
        const msg = toTriggerMessage(
            {
                ...baseRow,
                eventType: 'record.created',
                payloadJson: { recordId: 'r1', collectionId: 'c1' },
            },
            'tenant-a',
        );
        assert.strictEqual(msg.kind, 'record');
        assert.strictEqual(msg.eventType, 'record.created');
        assert.strictEqual(msg.tenantId, 'tenant-a');
        assert.strictEqual(msg.outboxEventId, baseRow.id);
        assert.deepStrictEqual(msg.payload, { recordId: 'r1', collectionId: 'c1' });
        assert.strictEqual(msg.createdAt, '2026-04-19T10:00:00.000Z');
    });

    it('maps record.updated and record.deleted to kind=record', () => {
        const updated = toTriggerMessage(
            { ...baseRow, eventType: 'record.updated', payloadJson: {} },
            'tenant-a',
        );
        const deleted = toTriggerMessage(
            { ...baseRow, eventType: 'record.deleted', payloadJson: {} },
            'tenant-a',
        );
        assert.strictEqual(updated.kind, 'record');
        assert.strictEqual(deleted.kind, 'record');
    });

    it('defaults workflow.trigger to webhook kind', () => {
        const msg = toTriggerMessage(
            { ...baseRow, eventType: 'workflow.trigger', payloadJson: {} },
            'tenant-a',
        );
        assert.strictEqual(msg.kind, 'webhook');
    });

    it('routes workflow.trigger with kind=cron in payload to kind=cron', () => {
        const msg = toTriggerMessage(
            {
                ...baseRow,
                eventType: 'workflow.trigger',
                payloadJson: { kind: 'cron', triggerId: 't1' },
            },
            'tenant-a',
        );
        assert.strictEqual(msg.kind, 'cron');
    });

    it('normalises null payload to empty object', () => {
        const msg = toTriggerMessage(
            { ...baseRow, eventType: 'record.created', payloadJson: null },
            'tenant-a',
        );
        assert.deepStrictEqual(msg.payload, {});
    });
});
