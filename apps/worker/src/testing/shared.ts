/**
 * Shared test utilities for the worker test suite.
 *
 * The test layer is deliberately small: we mock the tenant DB and SQS at the
 * `ToolExecutionRuntime` seam and the AI provider via the `AgentProvider`
 * interface. That lets step-execution, tool-execution and agent-loop code
 * run end-to-end against plain in-memory objects with no Postgres / Redis /
 * OpenAI dependency, so `pnpm test` stays fast and hermetic.
 */

import type { WorkflowStepMessage } from '@neon-monorepo/sqs';
import type { ToolExecutionRuntime } from '../engine/tools/tool-registry.js';
import type { TenantAIAgentPolicy } from '../engine/types/ai-agent-policy.js';
import type {
    AgentProvider,
    AgentProviderGenerateInput,
    AgentProviderGenerateOutput,
    AgentToolCall,
} from '../engine/providers/agent-provider.js';

/**
 * A recording stub for the SQS enqueue side of the tool runtime. Every
 * `enqueueMessages` call is captured in `messages` so tests can assert on
 * shape and ordering without hitting the real SQS client.
 */
export interface EnqueueRecorder {
    messages: WorkflowStepMessage[];
    enqueue: (msgs: WorkflowStepMessage[]) => Promise<unknown>;
}

export function createEnqueueRecorder(): EnqueueRecorder {
    const messages: WorkflowStepMessage[] = [];
    return {
        messages,
        enqueue: async (msgs) => {
            messages.push(...msgs);
            return { successful: msgs.length, failed: 0 };
        },
    };
}

export const DEFAULT_TEST_AI_POLICY: TenantAIAgentPolicy = {
    enabled: true,
    maxRunsPerHour: 100,
    maxToolCallsPerHour: 500,
    maxOutboundCallsPerHour: 200,
    maxConcurrentSteps: 5,
};

export interface MockRuntimeOverrides {
    tenantId?: string;
    workflowRunId?: string;
    workflowId?: string;
    stepKey?: string;
    stepType?: string;
    context?: Record<string, unknown>;
    allowedOutboundDomains?: string[];
    aiAgentPolicy?: TenantAIAgentPolicy;
    tenantDb?: unknown;
    enqueue?: EnqueueRecorder;
    secrets?: Record<string, string>;
    /**
     * When true, auto-provision an in-memory tenantDb stub that satisfies
     * `requireTenantRuntime` (i.e. the workflow run exists in the tenant DB).
     * Defaults to true for most tests; pass false when a test deliberately
     * needs to exercise the "run not found" code path.
     */
    tenantRunExists?: boolean;
}

/**
 * Build a ToolExecutionRuntime suitable for unit tests. Callers can pass an
 * in-memory `tenantDb` object — most tool tests either don't touch the DB or
 * hit narrow paths we stub ad-hoc.
 *
 * The returned runtime's `enqueueMessages` always records through the provided
 * EnqueueRecorder so tests can verify enqueue side effects.
 */
export function createMockRuntime(overrides: MockRuntimeOverrides = {}): {
    runtime: ToolExecutionRuntime;
    enqueue: EnqueueRecorder;
} {
    const enqueue = overrides.enqueue ?? createEnqueueRecorder();
    const secrets = overrides.secrets ?? {};
    const workflowRunId = overrides.workflowRunId ?? 'run-test-0001';

    // Default to an in-memory tenantDb that only supports the shape
    // `requireTenantRuntime` needs: a single-row select of workflowRuns
    // filtered by the current run id. Tests that need richer DB behavior
    // should pass their own `tenantDb`.
    const tenantDb = overrides.tenantDb ?? (
        overrides.tenantRunExists === false
            ? buildStubTenantDb({ runId: null })
            : buildStubTenantDb({ runId: workflowRunId })
    );

    const runtime: ToolExecutionRuntime = {
        tenantId: overrides.tenantId ?? 'tenant-test-0001',
        workflowRunId,
        workflowId: overrides.workflowId ?? 'wf-test-0001',
        stepKey: overrides.stepKey ?? 'step-1',
        stepType: overrides.stepType ?? 'ai_agent',
        context: overrides.context ?? {},
        allowedOutboundDomains: overrides.allowedOutboundDomains ?? [],
        aiAgentPolicy: overrides.aiAgentPolicy ?? DEFAULT_TEST_AI_POLICY,
        // Cast through unknown — the stub implements the narrow chained
        // query shape that the tool registry uses in tests.
        tenantDb: tenantDb as never,
        enqueueMessages: enqueue.enqueue,
        resolveSecret: async (key: string) => secrets[key] ?? null,
    };

    return { runtime, enqueue };
}

/**
 * Minimal drizzle-shaped stub used by the default test runtime.
 *
 * Supports only the `.select(...).from(...).where(...).limit(n)` chain that
 * `requireTenantRuntime` uses today. When tests need more complex queries
 * they should pass a full tenantDb stub.
 */
function buildStubTenantDb(opts: { runId: string | null }): unknown {
    const terminalArray: Array<Record<string, unknown>> = opts.runId
        ? [{ id: opts.runId }]
        : [];

    const chain = {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: (_n: number) => Promise.resolve(terminalArray),
        // Support `await select(...).from(...).where(...)` without `.limit()`
        // by making the chain itself thenable.
        then: (
            onFulfilled?: (value: Array<Record<string, unknown>>) => unknown,
            onRejected?: (reason: unknown) => unknown,
        ) => Promise.resolve(terminalArray).then(onFulfilled, onRejected),
    };
    return {
        select: () => chain,
    };
}

/**
 * Deterministic in-memory AI provider used to exercise the agent loop without
 * hitting OpenAI. `scripted` is the ordered list of responses — one per
 * provider.generate() call. Tests can inspect `calls` to assert on inputs.
 */
export interface MockAgentProvider extends AgentProvider {
    calls: AgentProviderGenerateInput[];
    scripted: AgentProviderGenerateOutput[];
}

export function createMockAgentProvider(
    scripted: AgentProviderGenerateOutput[],
): MockAgentProvider {
    const calls: AgentProviderGenerateInput[] = [];
    let index = 0;
    return {
        calls,
        scripted,
        async generate(input) {
            calls.push(input);
            const next = scripted[index++];
            if (!next) {
                throw new Error(
                    `MockAgentProvider exhausted: test scripted ${scripted.length} responses but the loop ran more iterations`,
                );
            }
            return next;
        },
    };
}

export function buildProviderResponse(params: {
    finalText?: string;
    toolCalls?: AgentToolCall[];
    stopReason?: string;
    promptTokens?: number;
    completionTokens?: number;
}): AgentProviderGenerateOutput {
    const promptTokens = params.promptTokens ?? 0;
    const completionTokens = params.completionTokens ?? 0;
    return {
        provider: 'openai',
        model: 'gpt-4o-mini',
        finalText: params.finalText ?? '',
        toolCalls: params.toolCalls ?? [],
        stopReason: params.stopReason ?? (params.toolCalls?.length ? 'tool_calls' : 'stop'),
        usage: {
            promptTokens,
            completionTokens,
            totalTokens: promptTokens + completionTokens,
        },
        raw: null,
    };
}
