/**
 * E2E Workflow Load Test
 *
 * Exercises the full real path:
 *   triggerRun() → INSERT to Neon DB → SendMessage to real AWS SQS
 *   → worker polls SQS → ReceiveMessage → executeStep() → DB updates
 *   → benchmark polls DB for completedAt
 *
 * Required env (loaded from .env at monorepo root via worker config):
 *   CONTROL_DB_URL, TENANT_CONN_ENCRYPTION_KEY
 *   SQS_WORKFLOW_QUEUE_URL, AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY
 *
 * Optional env:
 *   E2E_TENANT_ID            specific tenant ID (default: auto-detect first active tenant)
 *   E2E_TOTAL_RUNS           total workflow runs to trigger (default: 50)
 *   E2E_CONCURRENCY          concurrent trigger requests (default: 10)
 *   E2E_SPAWN_WORKER         '1' to spawn worker subprocess (default: 0 = assume external)
 *   E2E_WORKER_CONCURRENCY   worker WORKER_CONCURRENCY when spawned (default: 20)
 *   E2E_WORKER_POLL_MS       worker WORKER_POLL_INTERVAL_MS when spawned (default: 1000)
 *   E2E_TIMEOUT_SECONDS      max seconds to wait for completion (default: 120)
 *   E2E_CLEANUP              '0' to skip deleting test runs after the benchmark (default: 1)
 *   E2E_DAG_SHAPE            'trigger' | 'trigger_delay' (default: 'trigger')
 *   E2E_DELAY_MS             delay step duration when shape=trigger_delay (default: 200)
 */

import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createControlDb, getTenantDb, tenantSchema, controlSchema } from '@neon-monorepo/db';
import { sendWorkflowStepMessagesBatch } from '@neon-monorepo/sqs';
import { eq, inArray, and, isNotNull } from 'drizzle-orm';
import { decrypt } from '../utils/encryption.js';
import { env } from '../config/env.js';
import type { WorkflowStep, WorkflowDAG } from '../types/workflow.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ─── Config ─────────────────────────────────────────────────────────────────

type DagShape = 'trigger' | 'trigger_delay';

interface Config {
    tenantId: string | null;
    totalRuns: number;
    concurrency: number;
    spawnWorker: boolean;
    workerConcurrency: number;
    workerPollMs: number;
    timeoutMs: number;
    cleanup: boolean;
    dagShape: DagShape;
    delayMs: number;
}

function parseConfig(): Config {
    return {
        tenantId: process.env['E2E_TENANT_ID'] || null,
        totalRuns: parseInt(process.env['E2E_TOTAL_RUNS'] || '50', 10),
        concurrency: parseInt(process.env['E2E_CONCURRENCY'] || '10', 10),
        spawnWorker: process.env['E2E_SPAWN_WORKER'] === '1',
        workerConcurrency: parseInt(process.env['E2E_WORKER_CONCURRENCY'] || '20', 10),
        workerPollMs: parseInt(process.env['E2E_WORKER_POLL_MS'] || '1000', 10),
        timeoutMs: parseInt(process.env['E2E_TIMEOUT_SECONDS'] || '120', 10) * 1000,
        cleanup: process.env['E2E_CLEANUP'] !== '0',
        dagShape: (process.env['E2E_DAG_SHAPE'] as DagShape) || 'trigger',
        delayMs: parseInt(process.env['E2E_DELAY_MS'] || '200', 10),
    };
}

// ─── Concurrency limiter ─────────────────────────────────────────────────────

function createLimiter(concurrency: number) {
    let active = 0;
    const queue: Array<() => void> = [];

    return async function limit<T>(fn: () => Promise<T>): Promise<T> {
        await new Promise<void>((resolve) => {
            if (active < concurrency) {
                resolve();
            } else {
                queue.push(resolve);
            }
        });
        active++;
        try {
            return await fn();
        } finally {
            active--;
            if (queue.length > 0) {
                queue.shift()!();
            }
        }
    };
}

// ─── Percentile helper ───────────────────────────────────────────────────────

function percentile(sorted: number[], p: number): number {
    if (sorted.length === 0) return 0;
    const idx = Math.ceil((p / 100) * sorted.length) - 1;
    return sorted[Math.max(0, idx)]!;
}

// ─── Tenant resolution ───────────────────────────────────────────────────────

async function resolveTenant(
    controlDb: ReturnType<typeof createControlDb>,
    tenantId: string | null,
): Promise<{ tenantId: string; connString: string }> {
    if (tenantId) {
        const [project] = await controlDb
            .select({
                tenantId: controlSchema.tenantProjects.tenantId,
                encryptedConnString: controlSchema.tenantProjects.encryptedConnString,
                connStringIv: controlSchema.tenantProjects.connStringIv,
                connStringTag: controlSchema.tenantProjects.connStringTag,
            })
            .from(controlSchema.tenantProjects)
            .where(eq(controlSchema.tenantProjects.tenantId, tenantId))
            .limit(1);

        if (!project?.encryptedConnString || !project.connStringIv || !project.connStringTag) {
            throw new Error(`Tenant ${tenantId} not found or has no connection string`);
        }

        return {
            tenantId,
            connString: decrypt(
                project.encryptedConnString,
                project.connStringIv,
                project.connStringTag,
            ),
        };
    }

    // Auto-detect: first active tenant with a connection string
    const [row] = await controlDb
        .select({
            tenantId: controlSchema.tenants.id,
            encryptedConnString: controlSchema.tenantProjects.encryptedConnString,
            connStringIv: controlSchema.tenantProjects.connStringIv,
            connStringTag: controlSchema.tenantProjects.connStringTag,
        })
        .from(controlSchema.tenants)
        .innerJoin(
            controlSchema.tenantProjects,
            eq(controlSchema.tenantProjects.tenantId, controlSchema.tenants.id),
        )
        .where(
            and(
                eq(controlSchema.tenants.status, 'active'),
                isNotNull(controlSchema.tenantProjects.encryptedConnString),
            ),
        )
        .limit(1);

    if (!row?.encryptedConnString || !row.connStringIv || !row.connStringTag) {
        throw new Error('No active tenant with a connection string found in the control DB');
    }

    return {
        tenantId: row.tenantId,
        connString: decrypt(row.encryptedConnString, row.connStringIv, row.connStringTag),
    };
}

// ─── Benchmark workflow setup ─────────────────────────────────────────────────

const BENCHMARK_WORKFLOW_NAME = '__e2e_load_test__';

function buildDag(shape: DagShape, delayMs: number): WorkflowDAG {
    const steps: WorkflowStep[] = [
        { id: 'trigger_start', type: 'trigger', name: 'Trigger', config: {} },
    ];
    const edges: WorkflowDAG['edges'] = [];

    if (shape === 'trigger_delay') {
        steps.push({
            id: 'delay_step',
            type: 'delay',
            name: 'Delay',
            dependsOn: ['trigger_start'],
            config: { delayMs },
        });
        edges!.push({ from: 'trigger_start', to: 'delay_step' });
    }

    return { steps, edges };
}

async function ensureBenchmarkWorkflow(
    tenantDb: ReturnType<typeof getTenantDb>,
    dag: WorkflowDAG,
): Promise<{ workflowId: string; versionId: string }> {
    // Find or create the benchmark workflow row
    let workflowId: string;
    const [existing] = await tenantDb
        .select({ id: tenantSchema.workflows.id })
        .from(tenantSchema.workflows)
        .where(eq(tenantSchema.workflows.name, BENCHMARK_WORKFLOW_NAME))
        .limit(1);

    if (existing) {
        workflowId = existing.id;
    } else {
        const [created] = await tenantDb
            .insert(tenantSchema.workflows)
            .values({
                name: BENCHMARK_WORKFLOW_NAME,
                description: 'E2E load test — managed automatically',
                status: 'active',
            })
            .returning({ id: tenantSchema.workflows.id });
        workflowId = created!.id;
    }

    // Always create a fresh published version so the DAG matches current config
    // First, unpublish any existing published versions
    await tenantDb
        .update(tenantSchema.workflowVersions)
        .set({ isPublished: false })
        .where(
            and(
                eq(tenantSchema.workflowVersions.workflowId, workflowId),
                eq(tenantSchema.workflowVersions.isPublished, true),
            ),
        );

    // Get current max version number
    const versions = await tenantDb
        .select({ version: tenantSchema.workflowVersions.version })
        .from(tenantSchema.workflowVersions)
        .where(eq(tenantSchema.workflowVersions.workflowId, workflowId));

    const nextVersion = versions.length > 0
        ? Math.max(...versions.map((v) => v.version)) + 1
        : 1;

    const [version] = await tenantDb
        .insert(tenantSchema.workflowVersions)
        .values({ workflowId, version: nextVersion, dag, isPublished: true })
        .returning({ id: tenantSchema.workflowVersions.id });

    return { workflowId, versionId: version!.id };
}

// ─── Trigger a single run ─────────────────────────────────────────────────────

async function triggerRun(
    tenantDb: ReturnType<typeof getTenantDb>,
    tenantId: string,
    workflowId: string,
    versionId: string,
    dag: WorkflowDAG,
    runIndex: number,
): Promise<string> {
    const initialSteps = dag.steps.filter((s) => !s.dependsOn || s.dependsOn.length === 0);
    const payload = { benchmarkRun: runIndex, triggeredAt: Date.now() };

    const [run] = await tenantDb
        .insert(tenantSchema.workflowRuns)
        .values({
            workflowId,
            versionId,
            status: 'pending',
            triggerType: 'api',
            triggerPayload: payload,
            context: {},
        })
        .returning({ id: tenantSchema.workflowRuns.id });

    const runId = run!.id;

    await tenantDb.insert(tenantSchema.workflowStepRuns).values(
        initialSteps.map((s) => ({
            runId,
            stepKey: s.id,
            stepType: s.type,
            status: 'queued' as const,
            input: payload,
            maxAttempts: 3,
        })),
    );

    await sendWorkflowStepMessagesBatch(
        initialSteps.map((s) => ({
            tenantId,
            workflowRunId: runId,
            stepKey: s.id,
            stepType: s.type,
            attempt: 1,
            context: { trigger: payload },
        })),
        env.sqs.workflowQueueUrl,
    );

    return runId;
}

// ─── Poll for completion ──────────────────────────────────────────────────────

interface RunResult {
    id: string;
    status: string;
    createdAt: Date;
    completedAt: Date | null;
}

async function pollForCompletion(
    tenantDb: ReturnType<typeof getTenantDb>,
    runIds: string[],
    timeoutMs: number,
): Promise<Map<string, RunResult>> {
    const remaining = new Set(runIds);
    const results = new Map<string, RunResult>();
    const deadline = Date.now() + timeoutMs;
    const CHUNK_SIZE = 100;
    const POLL_INTERVAL_MS = 800;

    process.stdout.write('\nWaiting for worker to process runs');

    while (remaining.size > 0) {
        if (Date.now() >= deadline) {
            process.stdout.write(` [TIMEOUT — ${remaining.size} runs still pending]\n`);
            break;
        }

        const ids = [...remaining];

        // Poll in chunks to stay within Postgres IN() limits
        for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
            const chunk = ids.slice(i, i + CHUNK_SIZE);
            if (chunk.length === 0) continue;

            const rows = await tenantDb
                .select({
                    id: tenantSchema.workflowRuns.id,
                    status: tenantSchema.workflowRuns.status,
                    createdAt: tenantSchema.workflowRuns.createdAt,
                    completedAt: tenantSchema.workflowRuns.completedAt,
                })
                .from(tenantSchema.workflowRuns)
                .where(inArray(tenantSchema.workflowRuns.id, chunk));

            for (const row of rows) {
                if (row.status === 'completed' || row.status === 'failed') {
                    results.set(row.id, row);
                    remaining.delete(row.id);
                }
            }
        }

        if (remaining.size > 0) {
            process.stdout.write('.');
            await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
        }
    }

    if (remaining.size === 0) {
        process.stdout.write(' done\n');
    }

    return results;
}

// ─── Cleanup ──────────────────────────────────────────────────────────────────

async function cleanupRuns(
    tenantDb: ReturnType<typeof getTenantDb>,
    runIds: string[],
): Promise<void> {
    const CHUNK_SIZE = 50;
    for (let i = 0; i < runIds.length; i += CHUNK_SIZE) {
        const chunk = runIds.slice(i, i + CHUNK_SIZE);
        if (chunk.length === 0) continue;
        await tenantDb
            .delete(tenantSchema.workflowRuns)
            .where(inArray(tenantSchema.workflowRuns.id, chunk));
    }
}

// ─── Spawn worker ─────────────────────────────────────────────────────────────

function spawnWorker(config: Config): ChildProcess {
    const workerIndexPath = path.resolve(__dirname, '../../index.ts');
    const child = spawn('tsx', [workerIndexPath], {
        env: {
            ...process.env,
            WORKER_CONCURRENCY: String(config.workerConcurrency),
            WORKER_POLL_INTERVAL_MS: String(config.workerPollMs),
        },
        stdio: ['ignore', 'inherit', 'inherit'],
    });

    child.on('error', (err) => {
        console.error('[worker spawn error]', err.message);
    });

    return child;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
    const config = parseConfig();

    console.log('=== E2E Workflow Load Test ===');
    console.log(`DAG shape:          ${config.dagShape}${config.dagShape === 'trigger_delay' ? ` (delay ${config.delayMs}ms)` : ''}`);
    console.log(`Total runs:         ${config.totalRuns}`);
    console.log(`Trigger concurrency:${config.concurrency}`);
    console.log(`Spawn worker:       ${config.spawnWorker ? 'yes' : 'no (expecting external)'}`);
    if (config.spawnWorker) {
        console.log(`Worker concurrency: ${config.workerConcurrency}`);
        console.log(`Worker poll:        ${config.workerPollMs}ms`);
    }
    console.log(`Timeout:            ${config.timeoutMs / 1000}s`);
    console.log(`SQS queue:          ${env.sqs.workflowQueueUrl}`);
    console.log('');

    // Connect to control DB
    console.log('Connecting to control DB...');
    const controlDb = createControlDb(env.neon.controlDbUrl);

    // Resolve tenant
    console.log('Resolving tenant...');
    const { tenantId, connString } = await resolveTenant(controlDb, config.tenantId);
    console.log(`Tenant ID:          ${tenantId}`);

    // Connect to tenant DB
    const tenantDb = getTenantDb(connString, tenantId);

    // Ensure benchmark workflow
    console.log('Setting up benchmark workflow...');
    const dag = buildDag(config.dagShape, config.delayMs);
    const { workflowId, versionId } = await ensureBenchmarkWorkflow(tenantDb, dag);
    console.log(`Workflow ID:        ${workflowId}`);
    console.log(`Version ID:         ${versionId}`);
    console.log('');

    // Spawn worker if requested
    let workerProcess: ChildProcess | null = null;
    if (config.spawnWorker) {
        console.log('Spawning worker process...');
        workerProcess = spawnWorker(config);
        console.log(`Worker PID:         ${workerProcess.pid}`);
        // Give the worker time to connect to SQS and start polling
        console.log('Waiting 3s for worker startup...');
        await new Promise((resolve) => setTimeout(resolve, 3000));
        console.log('');
    } else {
        console.log('NOTE: Make sure the worker is running externally before proceeding.');
        console.log('      Run: pnpm --filter @neon-monorepo/worker dev');
        console.log('');
    }

    // Trigger phase
    console.log(`Triggering ${config.totalRuns} workflow runs (concurrency: ${config.concurrency})...`);
    const limit = createLimiter(config.concurrency);
    const runIds: string[] = [];
    const triggerStart = Date.now();

    const triggers = Array.from({ length: config.totalRuns }, (_, i) =>
        limit(() => triggerRun(tenantDb, tenantId, workflowId, versionId, dag, i)),
    );

    const settled = await Promise.allSettled(triggers);
    const triggerDurationMs = Date.now() - triggerStart;

    let triggerFailed = 0;
    for (const result of settled) {
        if (result.status === 'fulfilled') {
            runIds.push(result.value);
        } else {
            triggerFailed++;
            console.error('Trigger failed:', result.reason);
        }
    }

    const triggerSucceeded = runIds.length;
    console.log(`Triggered ${triggerSucceeded}/${config.totalRuns} runs in ${triggerDurationMs}ms (${triggerFailed} trigger failures)`);

    if (triggerSucceeded === 0) {
        console.error('All triggers failed — aborting.');
        workerProcess?.kill();
        process.exit(1);
    }

    // Poll for completion
    const pollStart = Date.now();
    const completionMap = await pollForCompletion(tenantDb, runIds, config.timeoutMs);
    const pollDurationMs = Date.now() - pollStart;

    // Compute latencies from DB timestamps (createdAt → completedAt)
    const latencies: number[] = [];
    let completedCount = 0;
    let failedCount = 0;
    let timedOutCount = 0;

    for (const runId of runIds) {
        const result = completionMap.get(runId);
        if (!result) {
            timedOutCount++;
            continue;
        }
        if (result.status === 'completed') completedCount++;
        else failedCount++;

        if (result.completedAt) {
            const latencyMs = result.completedAt.getTime() - result.createdAt.getTime();
            latencies.push(latencyMs);
        }
    }

    latencies.sort((a, b) => a - b);

    const totalDurationMs = triggerDurationMs + pollDurationMs;
    const throughput = triggerSucceeded > 0
        ? ((completedCount + failedCount) / (totalDurationMs / 1000)).toFixed(2)
        : '0.00';

    // Report
    console.log('');
    console.log('=== E2E Load Test Results ===');
    console.log(`DAG shape:          ${config.dagShape}`);
    console.log(`Total triggered:    ${triggerSucceeded}`);
    console.log(`Completed:          ${completedCount}`);
    console.log(`Failed:             ${failedCount}`);
    console.log(`Timed out:          ${timedOutCount}`);
    console.log(`Success rate:       ${triggerSucceeded > 0 ? ((completedCount / triggerSucceeded) * 100).toFixed(2) : '0.00'}%`);
    console.log('');
    console.log(`Trigger phase:      ${triggerDurationMs}ms`);
    console.log(`Poll/wait phase:    ${pollDurationMs}ms`);
    console.log(`Total duration:     ${totalDurationMs}ms`);
    console.log(`Throughput:         ${throughput} runs/sec`);
    console.log('');
    if (latencies.length > 0) {
        console.log('Latency (DB createdAt → completedAt):');
        console.log(`  p50:  ${percentile(latencies, 50).toFixed(0)}ms`);
        console.log(`  p95:  ${percentile(latencies, 95).toFixed(0)}ms`);
        console.log(`  p99:  ${percentile(latencies, 99).toFixed(0)}ms`);
        console.log(`  max:  ${latencies[latencies.length - 1]!.toFixed(0)}ms`);
        console.log(`  min:  ${latencies[0]!.toFixed(0)}ms`);
    } else {
        console.log('No latency data (no runs completed in time).');
    }

    // Cleanup
    if (config.cleanup && runIds.length > 0) {
        console.log('');
        process.stdout.write(`Cleaning up ${runIds.length} test runs...`);
        await cleanupRuns(tenantDb, runIds);
        process.stdout.write(' done\n');
    }

    // Kill spawned worker
    if (workerProcess) {
        console.log('Stopping worker...');
        workerProcess.kill('SIGTERM');
    }
}

main().catch((err) => {
    console.error('E2E load test failed:', err);
    process.exit(1);
});
