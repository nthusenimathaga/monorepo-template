/**
 * Tool executor tests — covers the security-critical control flow:
 *   - disabled-at-step-level tools are rejected with TOOL_NOT_ENABLED
 *   - unknown tool names are rejected with TOOL_NOT_FOUND
 *   - strict-object parseArgs rejects unknown fields
 *   - schedule_followup enqueues the expected SQS message shape
 *
 * The schedule_followup path was previously registered but never verified
 * end-to-end. Models can call this tool at runtime, so a silent breakage
 * would be worse than having no tool — these tests pin down the expected
 * enqueue shape.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { executeToolCall } from '../../engine/tools/tool-executor.js';
import { createMockRuntime } from '../shared.js';

describe('executeToolCall — gating', () => {
    it('rejects tools not enabled for this step', async () => {
        const { runtime } = createMockRuntime();
        const result = await executeToolCall(
            { id: 'tc_1', name: 'get_run_context', arguments: {} },
            runtime,
            [], // no tools enabled for this step
        );

        assert.equal(result.success, false);
        assert.equal(result.error?.code, 'TOOL_NOT_ENABLED');
    });

    it('rejects tools not registered in the catalog', async () => {
        const { runtime } = createMockRuntime();
        const result = await executeToolCall(
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            { id: 'tc_1', name: 'totally_made_up_tool' as any, arguments: {} },
            runtime,
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            ['totally_made_up_tool' as any],
        );

        assert.equal(result.success, false);
        assert.equal(result.error?.code, 'TOOL_NOT_FOUND');
    });

    it('rejects unknown fields in tool args (strict schema)', async () => {
        const { runtime } = createMockRuntime();
        const result = await executeToolCall(
            { id: 'tc_1', name: 'get_run_context', arguments: { unexpected: 'oops' } },
            runtime,
            ['get_run_context'],
        );

        assert.equal(result.success, false);
        // parseArgs returns an INVALID_TOOL_ARGS style code; exact code is
        // defined inside tool-registry parseStrictObject helpers.
        assert.ok(result.error);
        assert.notEqual(result.error?.code, 'TOOL_EXECUTION_FAILED');
    });

    it('executes get_run_context and returns the current runtime context', async () => {
        const { runtime } = createMockRuntime({
            context: { trigger: { email: 'a@b.com' } },
        });
        const result = await executeToolCall(
            { id: 'tc_1', name: 'get_run_context', arguments: {} },
            runtime,
            ['get_run_context'],
        );

        assert.equal(result.success, true);
        assert.deepEqual(result.output, { context: { trigger: { email: 'a@b.com' } } });
    });
});

describe('executeToolCall — schedule_followup', () => {
    it('enqueues a delayed SQS message with the followup payload merged into context', async () => {
        const { runtime, enqueue } = createMockRuntime({
            tenantId: 'tenant-xyz',
            workflowRunId: 'run-abc',
            workflowId: 'wf-123',
            stepKey: 'step-origin',
            stepType: 'ai_agent',
            context: { trigger: { userId: 'u-1' } },
        });

        const result = await executeToolCall(
            {
                id: 'tc_followup',
                name: 'schedule_followup',
                arguments: {
                    delay_seconds: 60,
                    step_key: 'step-recheck',
                    payload: { reminder: 'ping support' },
                },
            },
            runtime,
            ['schedule_followup'],
        );

        assert.equal(result.success, true, JSON.stringify(result.error));
        assert.equal(enqueue.messages.length, 1);

        const msg = enqueue.messages[0]!;
        assert.equal(msg.tenantId, 'tenant-xyz');
        assert.equal(msg.workflowRunId, 'run-abc');
        assert.equal(msg.stepKey, 'step-recheck');
        assert.equal(msg.stepType, 'ai_agent');
        assert.equal(msg.attempt, 1);
        assert.equal(msg.delaySeconds, 60);

        // Context must include the original trigger AND the new followup payload
        // — otherwise downstream steps lose the original inputs.
        assert.deepEqual(msg.context, {
            trigger: { userId: 'u-1' },
            followup: { reminder: 'ping support' },
        });

        // Return value should surface a schedule id, status and echoed delay so
        // the model can reason about when its callback will fire.
        assert.equal(result.output?.['status'], 'scheduled');
        assert.equal(result.output?.['delay_seconds'], 60);
        assert.ok(typeof result.output?.['schedule_id'] === 'string');
    });

    it('defaults step_key to the current step when not provided', async () => {
        const { runtime, enqueue } = createMockRuntime({
            stepKey: 'self-step',
            stepType: 'ai_agent',
        });

        const result = await executeToolCall(
            {
                id: 'tc_followup',
                name: 'schedule_followup',
                arguments: { delay_seconds: 10 },
            },
            runtime,
            ['schedule_followup'],
        );

        assert.equal(result.success, true);
        assert.equal(enqueue.messages[0]?.stepKey, 'self-step');
    });

    it('rejects delay_seconds outside the 1..900 range', async () => {
        const { runtime, enqueue } = createMockRuntime();

        const tooLarge = await executeToolCall(
            { id: 'tc_1', name: 'schedule_followup', arguments: { delay_seconds: 10_000 } },
            runtime,
            ['schedule_followup'],
        );
        const tooSmall = await executeToolCall(
            { id: 'tc_2', name: 'schedule_followup', arguments: { delay_seconds: 0 } },
            runtime,
            ['schedule_followup'],
        );

        assert.equal(tooLarge.success, false);
        assert.equal(tooSmall.success, false);
        assert.equal(enqueue.messages.length, 0, 'no SQS message should be enqueued on validation failure');
    });

    it('rejects unknown fields in schedule_followup args', async () => {
        const { runtime, enqueue } = createMockRuntime();

        const result = await executeToolCall(
            {
                id: 'tc_1',
                name: 'schedule_followup',
                arguments: { delay_seconds: 30, rogue_field: true },
            },
            runtime,
            ['schedule_followup'],
        );

        assert.equal(result.success, false);
        assert.equal(enqueue.messages.length, 0);
    });
});
