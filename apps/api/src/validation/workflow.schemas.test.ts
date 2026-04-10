import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorkflowVersionSchema } from './workflow.schemas.js';

function buildAiAgentStepConfig(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        provider: 'openai',
        model: 'gpt-4o-mini',
        systemPrompt: 'You are a workflow automation assistant.',
        prompt: 'Summarize this JSON context: {{trigger}}',
        tools: ['get_run_context'],
        maxIterations: 3,
        maxToolCallsPerStep: 2,
        stepTimeoutMs: 60000,
        maxResponseBytes: 20000,
        allowedOutboundDomains: ['api.openai.com'],
        temperature: 0.2,
        outputMode: 'text',
        ...overrides,
    };
}

function buildDagWithAiAgent(configOverrides: Record<string, unknown> = {}) {
    return {
        steps: [
            {
                id: 'trigger_1',
                type: 'trigger',
                name: 'Trigger',
                config: {},
            },
            {
                id: 'agent_1',
                type: 'ai_agent',
                name: 'Agent',
                dependsOn: ['trigger_1'],
                config: buildAiAgentStepConfig(configOverrides),
            },
        ],
        edges: [{ from: 'trigger_1', to: 'agent_1' }],
    };
}

test('workflow schema accepts valid ai_agent config and applies feature flag defaults', () => {
    const parsed = createWorkflowVersionSchema.safeParse({
        dag: buildDagWithAiAgent(),
    });

    assert.equal(parsed.success, true);
    if (!parsed.success) return;

    const aiStep = parsed.data.dag.steps.find((step) => step.type === 'ai_agent');
    assert.ok(aiStep);

    const featureFlags = (aiStep.config as Record<string, unknown>)['featureFlags'] as Record<string, boolean>;
    assert.deepEqual(featureFlags, {
        enableToolCalls: true,
        includeExecutionTrace: true,
    });

    const memory = (aiStep.config as Record<string, unknown>)['memory'] as Record<string, unknown>;
    assert.deepEqual(memory, {
        enabled: false,
        maxMessages: 12,
        maxCharsPerMessage: 600,
        maxInjectedChars: 6000,
    });
});

test('workflow schema rejects ai_agent config when prompt is missing', () => {
    const config = buildAiAgentStepConfig();
    // Remove prompt to enforce strict Phase 5 contract.
    delete config['prompt'];

    const parsed = createWorkflowVersionSchema.safeParse({
        dag: {
            steps: [
                {
                    id: 'agent_1',
                    type: 'ai_agent',
                    name: 'Agent',
                    config,
                },
            ],
        },
    });

    assert.equal(parsed.success, false);
    if (parsed.success) return;

    const issues = parsed.error.issues.map((issue) => issue.path.join('.'));
    assert.ok(issues.includes('dag.steps.0.config.prompt'));
});

test('workflow schema rejects duplicate ai_agent tools', () => {
    const parsed = createWorkflowVersionSchema.safeParse({
        dag: buildDagWithAiAgent({ tools: ['get_run_context', 'get_run_context'] }),
    });

    assert.equal(parsed.success, false);
    if (parsed.success) return;

    const duplicateToolError = parsed.error.issues.find((issue) => issue.path.join('.') === 'dag.steps.1.config.tools');
    assert.ok(duplicateToolError);
    assert.equal(duplicateToolError.message, 'ai_agent tools must not contain duplicates');
});

test('workflow schema rejects non-boolean feature flags', () => {
    const parsed = createWorkflowVersionSchema.safeParse({
        dag: buildDagWithAiAgent({ featureFlags: { enableToolCalls: 'yes' } }),
    });

    assert.equal(parsed.success, false);
    if (parsed.success) return;

    const pathList = parsed.error.issues.map((issue) => issue.path.join('.'));
    assert.ok(pathList.includes('dag.steps.1.config.featureFlags.enableToolCalls'));
});

test('workflow schema rejects invalid memory bounds', () => {
    const parsed = createWorkflowVersionSchema.safeParse({
        dag: buildDagWithAiAgent({ memory: { enabled: true, maxMessages: 200 } }),
    });

    assert.equal(parsed.success, false);
    if (parsed.success) return;

    const pathList = parsed.error.issues.map((issue) => issue.path.join('.'));
    assert.ok(pathList.includes('dag.steps.1.config.memory.maxMessages'));
});
