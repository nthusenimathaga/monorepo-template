import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeReconciliation, reconcileSchedules, type ExpectedSchedule } from './scheduler-reconciler.service.js';
import { InMemorySchedulerAdapter, LoggingSchedulerAdapter, buildScheduleName } from './scheduler.service.js';

function expectedRow(overrides: Partial<ExpectedSchedule> = {}): ExpectedSchedule {
    return {
        name: buildScheduleName('t1', 'trig1'),
        expression: 'cron(0 9 * * ? *)',
        enabled: true,
        triggerId: 'trig1',
        tenantId: 't1',
        ...overrides,
    };
}

describe('computeReconciliation', () => {
    it('returns empty deltas when sides match', () => {
        const exp = expectedRow();
        const report = computeReconciliation(
            [exp],
            [{ name: exp.name, expression: exp.expression, enabled: exp.enabled }],
        );
        assert.deepEqual(report.totals, {
            expected: 1,
            actual: 1,
            missing: 0,
            orphaned: 0,
            drifted: 0,
        });
    });

    it('flags missing schedules when adapter lacks a DB row', () => {
        const exp = expectedRow();
        const report = computeReconciliation([exp], []);
        assert.equal(report.missing.length, 1);
        assert.equal(report.missing[0]!.triggerId, 'trig1');
        assert.equal(report.totals.missing, 1);
    });

    it('flags orphaned schedules when adapter has a schedule with no DB row', () => {
        const report = computeReconciliation(
            [],
            [{ name: 'wf_stale_deadbeef', expression: 'cron(0 0 * * ? *)', enabled: true }],
        );
        assert.equal(report.orphaned.length, 1);
        assert.equal(report.orphaned[0]!.name, 'wf_stale_deadbeef');
        assert.equal(report.totals.orphaned, 1);
    });

    it('flags drift when expression differs', () => {
        const exp = expectedRow();
        const report = computeReconciliation(
            [exp],
            [{ name: exp.name, expression: 'cron(0 10 * * ? *)', enabled: true }],
        );
        assert.equal(report.drifted.length, 1);
        assert.equal(report.drifted[0]!.expected.expression, exp.expression);
        assert.equal(report.drifted[0]!.actual.expression, 'cron(0 10 * * ? *)');
    });

    it('flags drift when enabled state differs', () => {
        const exp = expectedRow({ enabled: false });
        const report = computeReconciliation(
            [exp],
            [{ name: exp.name, expression: exp.expression, enabled: true }],
        );
        assert.equal(report.drifted.length, 1);
        assert.equal(report.drifted[0]!.expected.enabled, false);
        assert.equal(report.drifted[0]!.actual.enabled, true);
    });

    it('handles the full three-way mix in one pass', () => {
        const stay = expectedRow({ name: 'keep', triggerId: 'k' });
        const drift = expectedRow({ name: 'drift', triggerId: 'd', expression: 'rate(5 minutes)' });
        const miss = expectedRow({ name: 'missing', triggerId: 'm' });
        const report = computeReconciliation(
            [stay, drift, miss],
            [
                { name: 'keep', expression: stay.expression, enabled: true },
                { name: 'drift', expression: 'rate(10 minutes)', enabled: true },
                { name: 'orphan', expression: 'cron(0 0 * * ? *)', enabled: true },
            ],
        );
        assert.equal(report.totals.missing, 1);
        assert.equal(report.totals.orphaned, 1);
        assert.equal(report.totals.drifted, 1);
    });
});

describe('reconcileSchedules', () => {
    it('uses the adapter listSchedules output', async () => {
        const adapter = new InMemorySchedulerAdapter();
        await adapter.createSchedule({
            name: 'wf_t1_trig1',
            scheduleExpression: 'cron(0 9 * * ? *)',
            payload: { kind: 'cron', tenantId: 't1', workflowId: 'w1', triggerId: 'trig1' },
        });
        const report = await reconcileSchedules({
            adapter,
            expected: [
                expectedRow({ name: 'wf_t1_trig1', expression: 'cron(0 9 * * ? *)', triggerId: 'trig1' }),
            ],
        });
        assert.equal(report.totals.missing, 0);
        assert.equal(report.totals.orphaned, 0);
    });

    it('throws when adapter cannot list', async () => {
        const adapter = new LoggingSchedulerAdapter();
        await assert.rejects(
            () => reconcileSchedules({ adapter, expected: [] }),
            /does not implement listSchedules/,
        );
    });
});
