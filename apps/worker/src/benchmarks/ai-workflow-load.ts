import { spawn } from 'node:child_process';

interface OrchestratorConfig {
    processes: number;
    workflowsPerProcess: number;
    concurrencyPerProcess: number;
    mockAi: boolean;
    mockAiLatencyMs: number;
    stepTimeoutMs: number;
    model: string;
    promptSize: number;
    workflowShape: 'simple' | 'complex';
    delayStepMs: number;
    agentSteps: number;
    agentMaxIterations: number;
    conditionContextSize: number;
}

interface WorkerResult {
    type: 'benchmark_result';
    workerIndex: number;
    workflows: number;
    completed: number;
    failed: number;
    durationMs: number;
    timings: Array<{ durationMs: number; success: boolean }>;
}

interface WorkerError {
    type: 'benchmark_error';
    message: string;
}

function parseIntArg(name: string, fallback: number): number {
    const value = process.env[name];
    if (!value) return fallback;

    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) {
        throw new Error(`${name} must be a non-negative number`);
    }

    return Math.trunc(parsed);
}

function parseConfig(): OrchestratorConfig {
    const workflowShape = (process.env['LOAD_WORKFLOW_SHAPE'] ?? 'simple') as 'simple' | 'complex';

    return {
        processes: parseIntArg('LOAD_PROCESSES', 4),
        workflowsPerProcess: parseIntArg('LOAD_WORKFLOWS_PER_PROCESS', 250),
        concurrencyPerProcess: parseIntArg('LOAD_CONCURRENCY_PER_PROCESS', 20),
        mockAi: process.env['LOAD_MOCK_AI'] !== '0',
        mockAiLatencyMs: parseIntArg('LOAD_MOCK_AI_LATENCY_MS', 40),
        stepTimeoutMs: parseIntArg('LOAD_STEP_TIMEOUT_MS', 15000),
        model: String(process.env['LOAD_MODEL'] ?? 'gpt-4o-mini'),
        promptSize: parseIntArg('LOAD_PROMPT_SIZE', 256),
        workflowShape,
        delayStepMs: parseIntArg('LOAD_DELAY_STEP_MS', 5),
        agentSteps: parseIntArg('LOAD_AGENT_STEPS', 3),
        agentMaxIterations: parseIntArg('LOAD_AGENT_MAX_ITERATIONS', 1),
        conditionContextSize: parseIntArg('LOAD_CONDITION_CONTEXT_SIZE', 64),
    };
}

function percentile(sorted: number[], p: number): number {
    if (sorted.length === 0) return 0;
    const index = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
    return sorted[index] ?? 0;
}

function formatMs(value: number): string {
    return `${value.toFixed(2)}ms`;
}

function createWorkerEnv(config: OrchestratorConfig, workerIndex: number): NodeJS.ProcessEnv {
    const openAiKey = config.mockAi
        ? (process.env['OPENAI_API_KEY'] ?? 'mock-openai-key')
        : process.env['OPENAI_API_KEY'];

    return {
        ...process.env,
        LOAD_WORKER_INDEX: String(workerIndex),
        LOAD_WORKFLOWS_PER_PROCESS: String(config.workflowsPerProcess),
        LOAD_CONCURRENCY_PER_PROCESS: String(config.concurrencyPerProcess),
        LOAD_MOCK_AI: config.mockAi ? '1' : '0',
        LOAD_MOCK_AI_LATENCY_MS: String(config.mockAiLatencyMs),
        LOAD_STEP_TIMEOUT_MS: String(config.stepTimeoutMs),
        LOAD_MODEL: config.model,
        LOAD_PROMPT_SIZE: String(config.promptSize),
        LOAD_WORKFLOW_SHAPE: config.workflowShape,
        LOAD_DELAY_STEP_MS: String(config.delayStepMs),
        LOAD_AGENT_STEPS: String(config.agentSteps),
        LOAD_AGENT_MAX_ITERATIONS: String(config.agentMaxIterations),
        LOAD_CONDITION_CONTEXT_SIZE: String(config.conditionContextSize),
        OPENAI_API_KEY: openAiKey,
        NODE_ENV: 'production',
    };
}

async function runWorker(config: OrchestratorConfig, workerIndex: number): Promise<WorkerResult> {
    return new Promise((resolve, reject) => {
        const child = spawn(
            'pnpm',
            ['exec', 'tsx', 'src/benchmarks/ai-workflow-load.worker.ts'],
            {
                cwd: process.cwd(),
                env: createWorkerEnv(config, workerIndex),
                stdio: ['ignore', 'pipe', 'pipe'],
            },
        );

        let stdout = '';
        let stderr = '';

        child.stdout.on('data', (chunk: Buffer | string) => {
            stdout += chunk.toString();
        });

        child.stderr.on('data', (chunk: Buffer | string) => {
            stderr += chunk.toString();
        });

        child.on('error', (error) => {
            reject(error);
        });

        child.on('close', (code) => {
            const lines = stdout
                .split('\n')
                .map((line) => line.trim())
                .filter((line) => line.length > 0);

            for (const line of lines) {
                try {
                    const parsed = JSON.parse(line) as WorkerResult | WorkerError;
                    if (parsed.type === 'benchmark_result') {
                        resolve(parsed);
                        return;
                    }
                    if (parsed.type === 'benchmark_error') {
                        reject(new Error(`Worker ${workerIndex}: ${parsed.message}`));
                        return;
                    }
                } catch {
                    // Ignore non-JSON lines and continue.
                }
            }

            const detail = stderr.trim() || stdout.trim() || `exit code ${String(code)}`;
            reject(new Error(`Worker ${workerIndex} failed: ${detail}`));
        });
    });
}

async function main(): Promise<void> {
    const config = parseConfig();
    const totalPlanned = config.processes * config.workflowsPerProcess;

    if (config.processes < 1) {
        throw new Error('LOAD_PROCESSES must be at least 1');
    }
    if (config.concurrencyPerProcess < 1) {
        throw new Error('LOAD_CONCURRENCY_PER_PROCESS must be at least 1');
    }
    if (!config.mockAi && !process.env['OPENAI_API_KEY']) {
        throw new Error('OPENAI_API_KEY is required when LOAD_MOCK_AI=0');
    }

    const started = performance.now();
    const workerPromises = Array.from({ length: config.processes }, (_, idx) => runWorker(config, idx));
    const workerResults = await Promise.all(workerPromises);
    const durationMs = performance.now() - started;

    const allTimings = workerResults.flatMap((result) => result.timings.map((timing) => timing.durationMs));
    const sorted = [...allTimings].sort((a, b) => a - b);

    const completed = workerResults.reduce((sum, result) => sum + result.completed, 0);
    const failed = workerResults.reduce((sum, result) => sum + result.failed, 0);
    const throughput = durationMs > 0 ? completed / (durationMs / 1000) : 0;

    const summary = {
        mode: config.mockAi ? 'mock-ai' : 'real-ai',
        workflowShape: config.workflowShape,
        processes: config.processes,
        workflowsPerProcess: config.workflowsPerProcess,
        concurrencyPerProcess: config.concurrencyPerProcess,
        delayStepMs: config.delayStepMs,
        agentSteps: config.workflowShape === 'complex' ? config.agentSteps : 1,
        agentMaxIterations: config.agentMaxIterations,
        conditionContextSize: config.conditionContextSize,
        totalPlanned,
        completed,
        failed,
        successRate: totalPlanned > 0 ? (completed / totalPlanned) * 100 : 0,
        durationMs,
        throughputPerSecond: throughput,
        latency: {
            p50Ms: percentile(sorted, 50),
            p95Ms: percentile(sorted, 95),
            p99Ms: percentile(sorted, 99),
            maxMs: sorted[sorted.length - 1] ?? 0,
        },
    };

    process.stdout.write('\n=== AI Workflow Load Test Summary ===\n');
    process.stdout.write(`Mode: ${summary.mode}\n`);
    process.stdout.write(`Workflow shape: ${summary.workflowShape}\n`);
    process.stdout.write(`Processes: ${summary.processes}\n`);
    process.stdout.write(`Workflows per process: ${summary.workflowsPerProcess}\n`);
    process.stdout.write(`Concurrency per process: ${summary.concurrencyPerProcess}\n`);
    process.stdout.write(`Delay step: ${summary.delayStepMs}ms\n`);
    process.stdout.write(`AI steps/workflow: ${summary.agentSteps}\n`);
    process.stdout.write(`AI max iterations: ${summary.agentMaxIterations}\n`);
    process.stdout.write(`Condition context size: ${summary.conditionContextSize}\n`);
    process.stdout.write(`Total planned workflows: ${summary.totalPlanned}\n`);
    process.stdout.write(`Completed: ${summary.completed}\n`);
    process.stdout.write(`Failed: ${summary.failed}\n`);
    process.stdout.write(`Success rate: ${summary.successRate.toFixed(2)}%\n`);
    process.stdout.write(`Total duration: ${formatMs(summary.durationMs)}\n`);
    process.stdout.write(`Throughput: ${summary.throughputPerSecond.toFixed(2)} workflows/sec\n`);
    process.stdout.write(`Latency p50: ${formatMs(summary.latency.p50Ms)}\n`);
    process.stdout.write(`Latency p95: ${formatMs(summary.latency.p95Ms)}\n`);
    process.stdout.write(`Latency p99: ${formatMs(summary.latency.p99Ms)}\n`);
    process.stdout.write(`Latency max: ${formatMs(summary.latency.maxMs)}\n`);
    process.stdout.write('\nRaw JSON summary:\n');
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
}

main().catch((error) => {
    const message = error instanceof Error ? error.message : 'Unknown load-test error';
    process.stderr.write(`${message}\n`);
    process.exit(1);
});
