import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TenantDb } from '@neon-monorepo/db';
import { executeToolCall } from './tool-executor.js';
import type { ToolExecutionRuntime } from './tool-registry.js';

function createRuntime(): ToolExecutionRuntime {
    const fakeDb = {
        select: () => ({
            from: () => ({
                where: () => ({
                    limit: async () => [{ id: 'run_1' }],
                }),
            }),
        }),
    } as unknown as TenantDb;

    return {
        tenantId: 'tenant_1',
        workflowRunId: 'run_1',
        workflowId: 'workflow_1',
        stepKey: 'agent_step',
        stepType: 'ai_agent',
        context: { trigger: { hello: 'world' } },
        allowedOutboundDomains: ['api.openai.com'],
        tenantDb: fakeDb,
        enqueueMessages: async () => [],
    };
}

test('tool executor rejects unknown args via strict validation', async () => {
    const result = await executeToolCall(
        {
            id: 'call_1',
            name: 'get_run_context',
            arguments: { unexpected: true },
        },
        createRuntime(),
        ['get_run_context'],
    );

    assert.equal(result.success, false);
    assert.equal(result.error?.code, 'INVALID_TOOL_ARGS');
});

test('tool executor rejects unsafe call_rest_api localhost endpoint', async () => {
    const result = await executeToolCall(
        {
            id: 'call_2',
            name: 'call_rest_api',
            arguments: { endpoint: 'http://localhost:3000' },
        },
        createRuntime(),
        ['call_rest_api'],
    );

    assert.equal(result.success, false);
    assert.equal(result.error?.code, 'UNSAFE_URL');
});

test('tool executor rejects disabled tool invocation', async () => {
    const result = await executeToolCall(
        {
            id: 'call_3',
            name: 'list_workflows',
            arguments: {},
        },
        createRuntime(),
        ['get_run_context'],
    );

    assert.equal(result.success, false);
    assert.equal(result.error?.code, 'TOOL_NOT_ENABLED');
});

test('tool executor returns run context when args are valid', async () => {
    const result = await executeToolCall(
        {
            id: 'call_4',
            name: 'get_run_context',
            arguments: {},
        },
        createRuntime(),
        ['get_run_context'],
    );

    assert.equal(result.success, true);
    assert.deepEqual(result.output, { context: { trigger: { hello: 'world' } } });
});
