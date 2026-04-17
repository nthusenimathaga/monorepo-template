import type { WorkflowStep } from '../types/workflow.js';
import { executeStep } from '../engine/execution/step-executor.js';
import type { ToolExecutionRuntime } from '../engine/tools/tool-registry.js';
import { logger } from '../config/logger.js';

interface WorkerConfig {
    workerIndex: number;
    workflows: number;
    concurrency: number;
    mockAi: boolean;
    mockLatencyMs: number;
    timeoutMs: number;
    model: string;
    promptSize: number;
    workflowShape: 'simple' | 'complex';
    delayStepMs: number;
    agentSteps: number;
    agentMaxIterations: number;
    conditionContextSize: number;
}

interface StepTiming {
    durationMs: number;
    success: boolean;
}

interface WorkerResult {
    workerIndex: number;
    workflows: number;
    completed: number;
    failed: number;
    durationMs: number;
    timings: StepTiming[];
}

function parseWorkerConfig(): WorkerConfig {
    const workerIndex = Number(process.env['LOAD_WORKER_INDEX'] ?? 0);
    const workflows = Number(process.env['LOAD_WORKFLOWS_PER_PROCESS'] ?? 100);
    const concurrency = Number(process.env['LOAD_CONCURRENCY_PER_PROCESS'] ?? 10);
    const mockAi = process.env['LOAD_MOCK_AI'] !== '0';
    const mockLatencyMs = Number(process.env['LOAD_MOCK_AI_LATENCY_MS'] ?? 40);
    const timeoutMs = Number(process.env['LOAD_STEP_TIMEOUT_MS'] ?? 15000);
    const model = String(process.env['LOAD_MODEL'] ?? 'gpt-4o-mini');
    const promptSize = Number(process.env['LOAD_PROMPT_SIZE'] ?? 256);
    const workflowShape = (process.env['LOAD_WORKFLOW_SHAPE'] ?? 'simple') as 'simple' | 'complex';
    const delayStepMs = Number(process.env['LOAD_DELAY_STEP_MS'] ?? 5);
    const agentSteps = Number(process.env['LOAD_AGENT_STEPS'] ?? 3);
    const agentMaxIterations = Number(process.env['LOAD_AGENT_MAX_ITERATIONS'] ?? 1);
    const conditionContextSize = Number(process.env['LOAD_CONDITION_CONTEXT_SIZE'] ?? 64);

    return {
        workerIndex,
        workflows,
        concurrency,
        mockAi,
        mockLatencyMs,
        timeoutMs,
        model,
        promptSize,
        workflowShape,
        delayStepMs,
        agentSteps,
        agentMaxIterations,
        conditionContextSize,
    };
}

function installMockOpenAI(latencyMs: number): void {
    const existingFetch = globalThis.fetch;

    globalThis.fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

        if (url === 'https://api.openai.com/v1/chat/completions') {
            await new Promise((resolve) => setTimeout(resolve, latencyMs));

            const payload = {
                choices: [
                    {
                        finish_reason: 'stop',
                        message: {
                            content: 'Synthetic benchmark response',
                        },
                    },
                ],
            };

            return new Response(JSON.stringify(payload), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            });
        }

        if (!existingFetch) {
            return new Response(JSON.stringify({ error: 'fetch is not available' }), {
                status: 500,
                headers: { 'content-type': 'application/json' },
            });
        }

        return existingFetch(input as Parameters<typeof fetch>[0], init);
    };
}

function buildPrompt(size: number): string {
    const base = 'Summarize this client workflow status in one sentence.';
    if (size <= base.length) {
        return base;
    }

    const filler = ' workload context';
    let output = base;
    while (output.length < size) {
        output += filler;
    }

    return output.slice(0, size);
}

function createBenchmarkStep(config: WorkerConfig): WorkflowStep {
    return {
        id: 'agent_step',
        type: 'ai_agent',
        name: 'Agent Benchmark Step',
        config: {
            provider: 'openai',
            model: config.model,
            systemPrompt: 'You are a load-test assistant.',
            prompt: buildPrompt(config.promptSize),
            tools: [],
            maxIterations: config.agentMaxIterations,
            maxToolCallsPerStep: 1,
            stepTimeoutMs: config.timeoutMs,
            maxResponseBytes: 20000,
            allowedOutboundDomains: ['api.openai.com'],
            temperature: 0,
            outputMode: 'text',
            featureFlags: {
                enableToolCalls: false,
                includeExecutionTrace: false,
            },
            memory: {
                enabled: false,
                maxMessages: 8,
                maxCharsPerMessage: 500,
                maxInjectedChars: 3000,
            },
        },
    };
}

function createTriggerStep(): WorkflowStep {
    return {
        id: 'trigger_step',
        type: 'trigger',
        name: 'Trigger Step',
        config: {},
    };
}

function createConditionStep(): WorkflowStep {
    return {
        id: 'condition_step',
        type: 'condition',
        name: 'Condition Step',
        config: {
            leftPath: 'trigger.signal',
            operator: 'eq',
            right: true,
            trueBranchSteps: [],
            falseBranchSteps: [],
        },
    };
}

function createDelayStep(delayMs: number): WorkflowStep {
    return {
        id: 'delay_step',
        type: 'delay',
        name: 'Delay Step',
        config: {
            delayMs,
        },
    };
}

function createAiStep(stepIndex: number, config: WorkerConfig): WorkflowStep {
    const step = createBenchmarkStep(config);
    return {
        ...step,
        id: `agent_step_${stepIndex}`,
        name: `Agent Step ${stepIndex}`,
        config: {
            ...step.config,
            memory: {
                enabled: true,
                maxMessages: 12,
                maxCharsPerMessage: 500,
                maxInjectedChars: 4000,
            },
        },
    };
}

function createRuntime(workerIndex: number, workflowIndex: number): ToolExecutionRuntime {
    return {
        tenantId: `bench-tenant-${workerIndex}`,
        workflowRunId: `bench-run-${workerIndex}-${workflowIndex}`,
        workflowId: 'bench-workflow',
        stepKey: 'agent_step',
        stepType: 'ai_agent',
        context: {},
        allowedOutboundDomains: ['api.openai.com'],
        aiAgentPolicy: { enabled: true, maxRunsPerHour: 500, maxToolCallsPerHour: 5000, maxOutboundCallsPerHour: 1000, maxConcurrentSteps: 20 },
        tenantDb: {} as never,
        enqueueMessages: async () => ({ queued: 0 }),
        resolveSecret: async () => null,
    };
}

function createConditionPayload(size: number): Record<string, unknown> {
    const details: Record<string, unknown> = {};
    for (let i = 0; i < size; i++) {
        details[`field_${i}`] = `value_${i}`;
    }

    return {
        signal: true,
        details,
    };
}

async function executeSingleStep(
    step: WorkflowStep,
    runtime: ToolExecutionRuntime,
    context: Record<string, unknown>,
): Promise<{ success: boolean; output: Record<string, unknown> }> {
    runtime.stepKey = step.id;
    runtime.stepType = step.type;
    runtime.context = context;

    const result = await executeStep(step, context, runtime);
    return {
        success: result.success,
        output: result.output ?? {},
    };
}

async function executeSingleWorkflow(config: WorkerConfig, workflowIndex: number): Promise<StepTiming> {
    const start = performance.now();

    const runtime = createRuntime(config.workerIndex, workflowIndex);
    const context: Record<string, unknown> = {};

    const triggerPayload = createConditionPayload(config.conditionContextSize);

    const triggerStep = createTriggerStep();
    const triggerResult = await executeSingleStep(triggerStep, runtime, { trigger: triggerPayload });
    if (!triggerResult.success) {
        return { durationMs: performance.now() - start, success: false };
    }
    context[triggerStep.id] = triggerResult.output;
    context['trigger'] = triggerPayload;

    if (config.workflowShape === 'complex') {
        const conditionStep = createConditionStep();
        const conditionResult = await executeSingleStep(conditionStep, runtime, context);
        if (!conditionResult.success) {
            return { durationMs: performance.now() - start, success: false };
        }
        context[conditionStep.id] = conditionResult.output;

        if (config.delayStepMs > 0) {
            const delayStep = createDelayStep(config.delayStepMs);
            const delayResult = await executeSingleStep(delayStep, runtime, context);
            if (!delayResult.success) {
                return { durationMs: performance.now() - start, success: false };
            }
            context[delayStep.id] = delayResult.output;
        }
    }

    const aiStepCount = config.workflowShape === 'complex' ? Math.max(1, config.agentSteps) : 1;
    for (let i = 0; i < aiStepCount; i++) {
        const aiStep = createAiStep(i + 1, config);
        const aiResult = await executeSingleStep(aiStep, runtime, context);
        if (!aiResult.success) {
            return { durationMs: performance.now() - start, success: false };
        }
        context[aiStep.id] = aiResult.output;
    }

    const durationMs = performance.now() - start;

    return {
        durationMs,
        success: true,
    };
}

async function runBenchmark(config: WorkerConfig): Promise<WorkerResult> {
    logger.level = 'silent';

    if (config.mockAi) {
        installMockOpenAI(config.mockLatencyMs);
    }

    const timings: StepTiming[] = [];
    let failed = 0;

    const started = performance.now();
    let nextIndex = 0;

    async function runSlot(): Promise<void> {
        while (nextIndex < config.workflows) {
            const workflowIndex = nextIndex++;
            const timing = await executeSingleWorkflow(config, workflowIndex);
            timings.push(timing);
            if (!timing.success) {
                failed += 1;
            }
        }
    }

    const slots = Array.from({ length: Math.max(1, config.concurrency) }, () => runSlot());
    await Promise.all(slots);

    const durationMs = performance.now() - started;

    return {
        workerIndex: config.workerIndex,
        workflows: config.workflows,
        completed: config.workflows - failed,
        failed,
        durationMs,
        timings,
    };
}

async function main(): Promise<void> {
    const config = parseWorkerConfig();

    if (!config.mockAi && !process.env['OPENAI_API_KEY']) {
        throw new Error('OPENAI_API_KEY is required when LOAD_MOCK_AI=0');
    }

    const result = await runBenchmark(config);
    const payload = `${JSON.stringify({ type: 'benchmark_result', ...result })}\n`;
    await new Promise<void>((resolve, reject) => {
        process.stdout.write(payload, (error) => {
            if (error) {
                reject(error);
                return;
            }
            resolve();
        });
    });
}

main().catch((error) => {
    const message = error instanceof Error ? error.message : 'Unknown benchmark error';
    process.stderr.write(`${JSON.stringify({ type: 'benchmark_error', message })}\n`);
    process.exit(1);
});
