import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    InMemorySchedulerAdapter,
    LoggingSchedulerAdapter,
    buildScheduleName,
} from './scheduler.service.js';

describe('buildScheduleName', () => {
    it('produces a stable name within 64 characters', () => {
        const name = buildScheduleName(
            '11111111-1111-4111-8111-111111111111',
            '22222222-2222-4222-8222-222222222222',
        );
        assert.ok(name.startsWith('wf_11111111'));
        assert.ok(name.includes('_22222222'));
        assert.ok(name.length <= 64);
    });

    it('strips unsupported characters', () => {
        const name = buildScheduleName('abc!def', 'ghi@jkl');
        assert.match(name, /^wf_abc-def_ghi-jkl$/);
    });
});

describe('LoggingSchedulerAdapter', () => {
    it('emits warnings but never throws', async () => {
        const warnings: Array<Record<string, unknown>> = [];
        const logger = {
            warn(obj: Record<string, unknown>): void {
                warnings.push(obj);
            },
        };
        const a = new LoggingSchedulerAdapter(logger);
        await a.createSchedule({
            name: 'n',
            scheduleExpression: 'rate(1 hour)',
            payload: { kind: 'cron', tenantId: 't', workflowId: 'w', triggerId: 'g' },
        });
        await a.updateSchedule({ name: 'n', enabled: false });
        await a.deleteSchedule('n');
        assert.equal(warnings.length, 3);
    });
});

describe('InMemorySchedulerAdapter', () => {
    it('records create/update/delete calls and keeps in-memory state', async () => {
        const a = new InMemorySchedulerAdapter();
        await a.createSchedule({
            name: 's1',
            scheduleExpression: 'rate(5 minutes)',
            payload: { kind: 'cron', tenantId: 't1', workflowId: 'w1', triggerId: 'g1' },
        });
        assert.equal(a.calls.length, 1);
        assert.equal(a.schedules.get('s1')?.expression, 'rate(5 minutes)');

        await a.updateSchedule({ name: 's1', scheduleExpression: 'rate(10 minutes)' });
        assert.equal(a.schedules.get('s1')?.expression, 'rate(10 minutes)');

        await a.deleteSchedule('s1');
        assert.equal(a.schedules.has('s1'), false);
        assert.equal(a.calls.length, 3);
    });

    it('simulateFire emits a trigger message for enabled schedules', async () => {
        const a = new InMemorySchedulerAdapter();
        await a.createSchedule({
            name: 's1',
            scheduleExpression: 'rate(5 minutes)',
            payload: { kind: 'cron', tenantId: 't1', workflowId: 'w1', triggerId: 'g1' },
        });
        const msg = a.simulateFire('s1');
        assert.ok(msg);
        assert.equal(msg.kind, 'cron');
        assert.equal(msg.tenantId, 't1');
        assert.deepEqual(msg.payload, {
            kind: 'cron',
            tenantId: 't1',
            workflowId: 'w1',
            triggerId: 'g1',
        });
    });

    it('simulateFire returns null for disabled or missing schedules', async () => {
        const a = new InMemorySchedulerAdapter();
        assert.equal(a.simulateFire('nope'), null);
        await a.createSchedule({
            name: 's1',
            scheduleExpression: 'rate(1 hour)',
            payload: { kind: 'cron', tenantId: 't', workflowId: 'w', triggerId: 'g' },
        });
        await a.updateSchedule({ name: 's1', enabled: false });
        assert.equal(a.simulateFire('s1'), null);
    });

    it('throws when configured to fail', async () => {
        const a = new InMemorySchedulerAdapter({ create: true });
        await assert.rejects(
            () =>
                a.createSchedule({
                    name: 's',
                    scheduleExpression: 'rate(1 hour)',
                    payload: { kind: 'cron', tenantId: 't', workflowId: 'w', triggerId: 'g' },
                }),
            /scheduler create failed/,
        );
    });
});
