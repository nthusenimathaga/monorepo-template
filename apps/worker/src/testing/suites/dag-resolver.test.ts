/**
 * Pure-logic tests for the DAG resolver.
 *
 * These cover the non-obvious rules the step-executor depends on:
 *   - a step with completed deps becomes runnable
 *   - a step whose dep failed/skipped is itself marked skipped
 *   - condition __skipSteps blocks downstream steps
 *   - already-seen steps aren't scheduled twice
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveNextSteps, isWorkflowComplete, getFinalWorkflowStatus } from '../../engine/execution/dag-resolver.js';
import type { WorkflowDAG } from '../../types/workflow.js';

const dag: WorkflowDAG = {
    steps: [
        { id: 'trigger', type: 'trigger', name: 'Start', config: {} },
        { id: 'a', type: 'delay', name: 'A', config: {}, dependsOn: ['trigger'] },
        { id: 'b', type: 'delay', name: 'B', config: {}, dependsOn: ['trigger'] },
        { id: 'c', type: 'delay', name: 'C', config: {}, dependsOn: ['a', 'b'] },
    ],
};

describe('dag-resolver', () => {
    it('returns root steps when nothing has run yet', () => {
        const { nextSteps, skippedStepKeys } = resolveNextSteps(
            dag,
            new Set(),
            new Set(),
            new Set(),
            new Set(),
            new Set(),
        );
        assert.deepEqual(nextSteps.map((s) => s.id), ['trigger']);
        assert.deepEqual(skippedStepKeys, []);
    });

    it('schedules parallel steps when their shared dep completes', () => {
        const { nextSteps } = resolveNextSteps(
            dag,
            new Set(['trigger']),
            new Set(['trigger']),
            new Set(),
            new Set(),
            new Set(),
        );
        assert.deepEqual(nextSteps.map((s) => s.id).sort(), ['a', 'b']);
    });

    it('waits for all parents before scheduling a fan-in step', () => {
        const { nextSteps } = resolveNextSteps(
            dag,
            new Set(['trigger', 'a']),
            new Set(['trigger', 'a']),
            new Set(),
            new Set(),
            new Set(),
        );
        // b is queued but not yet completed, so c is not runnable
        assert.deepEqual(nextSteps.map((s) => s.id), ['b']);
    });

    it('marks downstream steps skipped when a dependency failed', () => {
        const { nextSteps, skippedStepKeys } = resolveNextSteps(
            dag,
            new Set(['trigger', 'a', 'b']),
            new Set(['trigger', 'b']),
            new Set(['a']),
            new Set(),
            new Set(),
        );
        assert.deepEqual(nextSteps, []);
        assert.deepEqual(skippedStepKeys, ['c']);
    });

    it('respects __skipSteps blocked set from condition output', () => {
        const { nextSteps, skippedStepKeys } = resolveNextSteps(
            dag,
            new Set(['trigger']),
            new Set(['trigger']),
            new Set(),
            new Set(),
            new Set(['a']),
        );
        // a is blocked by the condition branch decision, b still runs
        assert.deepEqual(nextSteps.map((s) => s.id), ['b']);
        assert.deepEqual(skippedStepKeys, ['a']);
    });

    it('detects completion when every step has finished (any terminal state)', () => {
        assert.equal(
            isWorkflowComplete(dag, new Set(['trigger', 'a', 'b', 'c']), new Set(), new Set()),
            true,
        );
        assert.equal(
            isWorkflowComplete(dag, new Set(['trigger', 'a', 'b']), new Set(), new Set()),
            false,
        );
    });

    it('marks run failed if any step failed', () => {
        assert.equal(getFinalWorkflowStatus(new Set(['a'])), 'failed');
        assert.equal(getFinalWorkflowStatus(new Set()), 'completed');
    });
});
