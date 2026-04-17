import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert';
import {
    createTenantApiClient,
    registerTestUser,
    createTestWorkflow,
    getTenantDbForTest,
    cleanupTenant,
    cleanupUser,
    type RegisteredTestUser,
} from '../fixtures/index.js';
import { readJson } from '../shared.js';
import { tenantSchema } from '@neon-monorepo/db';

/**
 * AI-agent Phase 0 validation tests — exercise the real workflow-version
 * validation path (POST /api/workflows/:id/versions) using a real JWT and
 * a real tenant DB. These tests don't actually run the agent; they validate
 * the DAG schema + tool allowlist + bounds.
 */

const PROVISION_TIMEOUT = 180_000;
const TEST_TIMEOUT = 30_000;

describe('AI Agent Workflow Steps - Phase 0 Validation', () => {
    let ctx: RegisteredTestUser;
    let client: ReturnType<typeof createTenantApiClient>;
    let workflowId: string;

    before(async () => {
        ctx = await registerTestUser({ name: 'AI Agent Tests', provisionTimeoutMs: PROVISION_TIMEOUT });
        client = createTenantApiClient(ctx.accessToken, ctx.tenantContext.externalOrgId);
    });

    after(async () => {
        if (ctx?.user?.id) await cleanupUser(ctx.user.id);
        if (ctx?.tenantId) await cleanupTenant(ctx.tenantId);
    });

    beforeEach(async () => {
        const db = await getTenantDbForTest(ctx.tenantId);
        await db.delete(tenantSchema.workflowVersions);
        await db.delete(tenantSchema.workflows);
        const workflow = await createTestWorkflow(ctx.tenantId, {
            name: 'AI Agent Workflow',
            status: 'active',
        });
        workflowId = workflow.id;
    });

    const postVersion = async (dag: unknown) =>
        client.postRaw(`/api/workflows/${workflowId}/versions`, { dag });

    it('should validate ai_agent step with allowed tool names', { timeout: TEST_TIMEOUT }, async () => {
        const dag = {
            steps: [
                { id: 'trigger', type: 'trigger', name: 'Trigger', dependsOn: [] },
                {
                    id: 'agent_step',
                    type: 'ai_agent',
                    name: 'Ai Agent',
                    dependsOn: ['trigger'],
                    config: {
                        provider: 'openai',
                        model: 'gpt-4o-mini',
                        systemPrompt: 'You are a helpful assistant.',
                        prompt: 'Do the task as described.',
                        tools: ['get_run_context', 'list_workflows'],
                        maxIterations: 5,
                        temperature: 0.2,
                        outputMode: 'text',
                    },
                },
            ],
            edges: [{ from: 'trigger', to: 'agent_step' }],
        };

        const response = await postVersion(dag);
        assert.strictEqual(response.status, 201, 'Should accept valid ai_agent config');

        const body = await readJson<{ version: { id: string } }>(response);
        assert(body.version.id, 'Should create version with ai_agent step');
    });

    it('should reject ai_agent with unknown tool names', { timeout: TEST_TIMEOUT }, async () => {
        const dag = {
            steps: [
                { id: 'trigger', type: 'trigger', name: 'Trigger', dependsOn: [] },
                {
                    id: 'agent_step',
                    type: 'ai_agent',
                    name: 'Ai Agent',
                    dependsOn: ['trigger'],
                    config: {
                        provider: 'openai',
                        model: 'gpt-4o-mini',
                        systemPrompt: 'You are helpful.',
                        prompt: 'Do the task as described.',
                        tools: ['unknown_tool', 'also_unknown'],
                        maxIterations: 5,
                    },
                },
            ],
            edges: [],
        };
        const response = await postVersion(dag);
        assert.strictEqual(response.status, 400, 'Should reject unknown tool names');
    });

    it('should reject ai_agent with maxIterations out of bounds', { timeout: TEST_TIMEOUT }, async () => {
        for (const iterations of [0, 13, -1]) {
            const dag = {
                steps: [
                    { id: 'trigger', type: 'trigger', name: 'Trigger', dependsOn: [] },
                    {
                        id: 'agent_step',
                        type: 'ai_agent',
                        name: 'Ai Agent',
                        dependsOn: ['trigger'],
                        config: {
                            provider: 'openai',
                            model: 'gpt-4o-mini',
                            systemPrompt: 'prompt',
                            prompt: 'Do the task as described.',
                            tools: ['get_run_context'],
                            maxIterations: iterations,
                        },
                    },
                ],
                edges: [],
            };
            const response = await postVersion(dag);
            assert.strictEqual(response.status, 400, `Should reject maxIterations=${iterations}`);
        }
    });

    it('should accept maxIterations within bounds (1-12)', { timeout: TEST_TIMEOUT }, async () => {
        for (const iterations of [1, 6, 12]) {
            const dag = {
                steps: [
                    { id: 'trigger', type: 'trigger', name: 'Trigger', dependsOn: [] },
                    {
                        id: 'agent_step',
                        type: 'ai_agent',
                        name: 'Ai Agent',
                        dependsOn: ['trigger'],
                        config: {
                            provider: 'openai',
                            model: 'gpt-4o-mini',
                            systemPrompt: 'prompt',
                            prompt: 'Do the task as described.',
                            tools: ['get_run_context'],
                            maxIterations: iterations,
                        },
                    },
                ],
                edges: [],
            };
            const response = await postVersion(dag);
            assert.strictEqual(response.status, 201, `Should accept maxIterations=${iterations}`);
        }
    });

    it('should validate temperature bounds (0-1)', { timeout: TEST_TIMEOUT }, async () => {
        for (const temp of [-0.1, 1.1, 2]) {
            const dag = {
                steps: [
                    {
                        id: 'agent_step',
                        type: 'ai_agent',
                        name: 'Ai Agent',
                        dependsOn: [],
                        config: {
                            provider: 'openai',
                            model: 'gpt-4o-mini',
                            systemPrompt: 'prompt',
                            prompt: 'Do the task as described.',
                            tools: [],
                            maxIterations: 5,
                            temperature: temp,
                        },
                    },
                ],
                edges: [],
            };
            const response = await postVersion(dag);
            assert.strictEqual(response.status, 400, `Should reject temperature=${temp}`);
        }
    });

    it('should accept temperature edge cases (0 and 1)', { timeout: TEST_TIMEOUT }, async () => {
        for (const temp of [0, 1]) {
            const dag = {
                steps: [
                    {
                        id: 'agent_step',
                        type: 'ai_agent',
                        name: 'Ai Agent',
                        dependsOn: [],
                        config: {
                            provider: 'openai',
                            model: 'gpt-4o-mini',
                            systemPrompt: 'prompt',
                            prompt: 'Do the task as described.',
                            tools: [],
                            maxIterations: 5,
                            temperature: temp,
                        },
                    },
                ],
                edges: [],
            };
            const response = await postVersion(dag);
            assert.strictEqual(response.status, 201, `Should accept temperature=${temp}`);
        }
    });

    it('should validate maxToolCallsPerStep bounds (1-25)', { timeout: TEST_TIMEOUT }, async () => {
        for (const limit of [0, 26]) {
            const dag = {
                steps: [
                    {
                        id: 'agent_step',
                        type: 'ai_agent',
                        name: 'Ai Agent',
                        dependsOn: [],
                        config: {
                            provider: 'openai',
                            model: 'gpt-4o-mini',
                            systemPrompt: 'prompt',
                            prompt: 'Do the task as described.',
                            tools: ['get_run_context'],
                            maxIterations: 5,
                            maxToolCallsPerStep: limit,
                        },
                    },
                ],
                edges: [],
            };
            const response = await postVersion(dag);
            assert.strictEqual(response.status, 400, `Should reject maxToolCallsPerStep=${limit}`);
        }
    });

    it('should validate stepTimeoutMs bounds (1000-300000)', { timeout: TEST_TIMEOUT }, async () => {
        for (const timeout of [999, 300_001]) {
            const dag = {
                steps: [
                    {
                        id: 'agent_step',
                        type: 'ai_agent',
                        name: 'Ai Agent',
                        dependsOn: [],
                        config: {
                            provider: 'openai',
                            model: 'gpt-4o-mini',
                            systemPrompt: 'prompt',
                            prompt: 'Do the task as described.',
                            tools: [],
                            maxIterations: 5,
                            stepTimeoutMs: timeout,
                        },
                    },
                ],
                edges: [],
            };
            const response = await postVersion(dag);
            assert.strictEqual(response.status, 400, `Should reject stepTimeoutMs=${timeout}`);
        }
    });

    it('should validate maxResponseBytes bounds (1024-1000000)', { timeout: TEST_TIMEOUT }, async () => {
        for (const bytes of [1023, 1_000_001]) {
            const dag = {
                steps: [
                    {
                        id: 'agent_step',
                        type: 'ai_agent',
                        name: 'Ai Agent',
                        dependsOn: [],
                        config: {
                            provider: 'openai',
                            model: 'gpt-4o-mini',
                            systemPrompt: 'prompt',
                            prompt: 'Do the task as described.',
                            tools: [],
                            maxIterations: 5,
                            maxResponseBytes: bytes,
                        },
                    },
                ],
                edges: [],
            };
            const response = await postVersion(dag);
            assert.strictEqual(response.status, 400, `Should reject maxResponseBytes=${bytes}`);
        }
    });

    it('should validate systemPrompt length (1-6000 chars)', { timeout: TEST_TIMEOUT }, async () => {
        const invalidCases = [
            { prompt: '', desc: 'empty' },
            { prompt: 'a'.repeat(6001), desc: 'too long' },
        ];

        for (const testCase of invalidCases) {
            const dag = {
                steps: [
                    {
                        id: 'agent_step',
                        type: 'ai_agent',
                        name: 'Ai Agent',
                        dependsOn: [],
                        config: {
                            provider: 'openai',
                            model: 'gpt-4o-mini',
                            systemPrompt: testCase.prompt,
                            prompt: 'Do the task as described.',
                            tools: [],
                            maxIterations: 5,
                        },
                    },
                ],
                edges: [],
            };
            const response = await postVersion(dag);
            assert.strictEqual(response.status, 400, `Should reject systemPrompt ${testCase.desc}`);
        }
    });

    it('should validate outputMode (text or json)', { timeout: TEST_TIMEOUT }, async () => {
        for (const mode of ['text', 'json']) {
            const dag = {
                steps: [
                    {
                        id: 'agent_step',
                        type: 'ai_agent',
                        name: 'Ai Agent',
                        dependsOn: [],
                        config: {
                            provider: 'openai',
                            model: 'gpt-4o-mini',
                            systemPrompt: 'prompt',
                            prompt: 'Do the task as described.',
                            tools: [],
                            maxIterations: 5,
                            outputMode: mode,
                        },
                    },
                ],
                edges: [],
            };
            const response = await postVersion(dag);
            assert.strictEqual(response.status, 201, `Should accept outputMode=${mode}`);
        }

        const invalidDag = {
            steps: [
                {
                    id: 'agent_step',
                    type: 'ai_agent',
                    name: 'Ai Agent',
                    dependsOn: [],
                    config: {
                        provider: 'openai',
                        model: 'gpt-4o-mini',
                        systemPrompt: 'prompt',
                        prompt: 'Do the task as described.',
                        tools: [],
                        maxIterations: 5,
                        outputMode: 'invalid',
                    },
                },
            ],
            edges: [],
        };
        const invalidRes = await postVersion(invalidDag);
        assert.strictEqual(invalidRes.status, 400, 'Should reject invalid outputMode');
    });

    it('should allow the full active tool surface', { timeout: TEST_TIMEOUT }, async () => {
        const allTools = [
            'get_run_context',
            'get_workflow_context',
            'list_workflows',
            'trigger_workflow',
            'schedule_followup',
            'fetch_url',
            'call_rest_api',
        ];

        const dag = {
            steps: [
                {
                    id: 'agent_step',
                    type: 'ai_agent',
                    name: 'Ai Agent',
                    dependsOn: [],
                    config: {
                        provider: 'openai',
                        model: 'gpt-4o-mini',
                        systemPrompt: 'prompt',
                        prompt: 'Do the task as described.',
                        tools: allTools,
                        maxIterations: 5,
                        allowedOutboundDomains: ['example.com'],
                    },
                },
            ],
            edges: [],
        };
        const response = await postVersion(dag);
        assert.strictEqual(response.status, 201, 'Should accept the full active tool surface');
    });

    it('should reject >25 allowedOutboundDomains', { timeout: TEST_TIMEOUT }, async () => {
        const tooMany = Array(26).fill(null).map((_, i) => `domain${i}.com`);
        const dag = {
            steps: [
                {
                    id: 'agent_step',
                    type: 'ai_agent',
                    name: 'Ai Agent',
                    dependsOn: [],
                    config: {
                        provider: 'openai',
                        model: 'gpt-4o-mini',
                        systemPrompt: 'prompt',
                        prompt: 'Do the task as described.',
                        tools: ['fetch_url'],
                        maxIterations: 5,
                        allowedOutboundDomains: tooMany,
                    },
                },
            ],
            edges: [],
        };
        const response = await postVersion(dag);
        assert.strictEqual(response.status, 400, 'Should reject >25 domains');
    });

    it('should require a non-empty allowlist when network tools are enabled', { timeout: TEST_TIMEOUT }, async () => {
        const dag = {
            steps: [
                {
                    id: 'agent_step',
                    type: 'ai_agent',
                    name: 'Ai Agent',
                    dependsOn: [],
                    config: {
                        provider: 'openai',
                        model: 'gpt-4o-mini',
                        systemPrompt: 'prompt',
                        prompt: 'Do the task as described.',
                        tools: ['fetch_url'],
                        maxIterations: 5,
                    },
                },
            ],
            edges: [],
        };
        const response = await postVersion(dag);
        assert.strictEqual(
            response.status,
            400,
            'Should require a non-empty allowlist for network tools',
        );
    });

    it('should accept a valid allowlist for network tools', { timeout: TEST_TIMEOUT }, async () => {
        const dag = {
            steps: [
                {
                    id: 'agent_step',
                    type: 'ai_agent',
                    name: 'Ai Agent',
                    dependsOn: [],
                    config: {
                        provider: 'openai',
                        model: 'gpt-4o-mini',
                        systemPrompt: 'prompt',
                        prompt: 'Do the task as described.',
                        tools: ['fetch_url'],
                        maxIterations: 5,
                        allowedOutboundDomains: ['example.com', 'api.example.com'],
                    },
                },
            ],
            edges: [],
        };
        const response = await postVersion(dag);
        assert.strictEqual(response.status, 201, 'Should accept a valid allowlist for network tools');
    });

    it('should accept empty allowedOutboundDomains when only non-network tools are enabled', { timeout: TEST_TIMEOUT }, async () => {
        const dag = {
            steps: [
                {
                    id: 'agent_step',
                    type: 'ai_agent',
                    name: 'Ai Agent',
                    dependsOn: [],
                    config: {
                        provider: 'openai',
                        model: 'gpt-4o-mini',
                        systemPrompt: 'prompt',
                        prompt: 'Do the task as described.',
                        tools: ['get_run_context'],
                        maxIterations: 5,
                        allowedOutboundDomains: [],
                    },
                },
            ],
            edges: [],
        };
        const response = await postVersion(dag);
        assert.strictEqual(response.status, 201, 'Should accept empty allowlist with no network tools');
    });
});
