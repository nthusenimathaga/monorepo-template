// OpenTelemetry must be initialized first so auto-instrumentation can patch
// modules (http, aws-sdk, ioredis, ...) before the app imports them.
import { initOtel, shutdownOtel } from './config/otel.js';
initOtel();

// Sentry runs second. When Honeycomb owns OTel, Sentry is told to skip its
// own OTel setup so the two SDKs don't collide on node core patching.
import { initSentry, Sentry } from './config/sentry.js';
initSentry();

import { createControlDb, getTenantDb, tenantSchema } from '@neon-monorepo/db';
import { sendWorkflowStepMessagesBatch } from '@neon-monorepo/sqs';
import { and, eq } from 'drizzle-orm';
import { logger } from './config/logger.js';
import { env, validateEnv } from './config/env.js';
import { waitForQuotaRedisReady, closeQuotaRedis } from './config/quota-redis.js';
import { startWorkerHealthServer, stopWorkerHealthServer } from './config/health-server.js';
import { pollWorkflowMessages, pollDlqMessages, deleteDlqMessage, getDecryptedTenantConnString } from './sqs/consumer.js';
import { TenantConcurrencyLimiter } from './utils/tenant-concurrency.js';
import { executeStep } from './engine/execution/step-executor.js';
import { resolveNextSteps, isWorkflowComplete, getFinalWorkflowStatus } from './engine/execution/dag-resolver.js';
import { loadTenantAIAgentPolicy } from './engine/execution/tenant-ai-agent-policy.js';
import { createSecretResolver } from './engine/tools/secrets-resolver.js';
import { redactSensitive } from './utils/redact.js';
import type { WorkflowStepMessage } from '@neon-monorepo/sqs';
import type { WorkflowDAG } from './types/workflow.js';
import type { ToolExecutionRuntime } from './engine/tools/tool-registry.js';
import type { Server } from 'node:http';

type StepRunStatus = 'pending' | 'queued' | 'running' | 'completed' | 'failed' | 'skipped';

// Module-scoped so both main() and shutdown() can reach it.
let healthServer: Server | null = null;

/**
 * Initialize worker and start polling SQS
 */
async function main() {
    logger.info({ env: env.nodeEnv }, 'Starting workflow worker');

    // Fail fast on missing critical env vars
    validateEnv();

    // Initialize control DB
    const controlDb = createControlDb(env.neon.controlDbUrl);
    logger.info('Control DB connection initialized');

    // Eagerly connect the quota Redis client so the first AI agent run doesn't
    // pay a cold-start penalty. A failure here is non-fatal: the quota guard
    // falls back to in-memory counting when Redis is unreachable.
    try {
        const ready = await waitForQuotaRedisReady(2500);
        if (ready) {
            logger.info('Quota Redis ready at startup');
        } else {
            logger.warn('Quota Redis unavailable at startup — quotas will use in-memory fallback');
        }
    } catch (err) {
        logger.warn({ err }, 'Quota Redis unavailable at startup — quotas will use in-memory fallback');
    }

    // Start the HTTP health server so orchestrators can probe the worker.
    // Tracked in module-scoped variable so the shutdown handler can close it.
    healthServer = startWorkerHealthServer(controlDb);

    const concurrencyLimiter = new TenantConcurrencyLimiter(
        Math.max(1, Math.ceil(env.worker.concurrency / 3)),
    );

    // Drain DLQ periodically in the background (every 60s)
    const dlqInterval = setInterval(async () => {
        try {
            const dlqMessages = await pollDlqMessages();
            for (const { message, receiptHandle } of dlqMessages) {
                await handleDlqMessage(message, controlDb);
                await deleteDlqMessage(receiptHandle);
            }
        } catch (err) {
            logger.error({ err }, 'DLQ drain iteration failed');
        }
    }, 60_000);
    dlqInterval.unref();

    // Start consuming messages (blocking poll loop)
    await pollWorkflowMessages(async (message: WorkflowStepMessage) => {
        await handleWorkflowStepMessage(message, controlDb);
    }, concurrencyLimiter);
}

/**
 * Handle a single workflow step execution message
 */
async function handleWorkflowStepMessage(
    message: WorkflowStepMessage,
    controlDb: ReturnType<typeof createControlDb>,
) {
    const { tenantId, workflowRunId, stepKey, attempt, context } = message;

    try {
        // Resolve tenant DB connection via control DB
        const connString = await getDecryptedTenantConnString(controlDb, tenantId);
        if (!connString) {
            logger.error({ tenantId }, 'Tenant connection string not found — skipping message');
            return;
        }

        const tenantDb = getTenantDb(connString, tenantId);

        // Load workflow run
        const [workflowRun] = await tenantDb
            .select()
            .from(tenantSchema.workflowRuns)
            .where(eq(tenantSchema.workflowRuns.id, workflowRunId))
            .limit(1);

        if (!workflowRun) {
            logger.error({ workflowRunId }, 'Workflow run not found');
            return;
        }

        // Guard: don't process a finished/cancelled run
        if (['cancelled', 'completed', 'failed'].includes(workflowRun.status)) {
            logger.warn({ workflowRunId, status: workflowRun.status }, 'Run is no longer active — skipping step');
            if (workflowRun.status === 'cancelled') {
                await skipOpenStepsForCancelledRun(tenantDb, workflowRunId);
            }
            return;
        }

        // Load DAG from versioned definition
        const [workflowVersion] = await tenantDb
            .select()
            .from(tenantSchema.workflowVersions)
            .where(eq(tenantSchema.workflowVersions.id, workflowRun.versionId))
            .limit(1);

        if (!workflowVersion) {
            logger.error({ versionId: workflowRun.versionId }, 'Workflow version not found');
            return;
        }

        const dag = workflowVersion.dag as unknown as WorkflowDAG;
        const step = dag.steps.find((s) => s.id === stepKey);
        if (!step) {
            logger.error({ stepKey, workflowRunId }, 'Step not found in DAG');
            return;
        }

        const [stepRun] = await tenantDb
            .select()
            .from(tenantSchema.workflowStepRuns)
            .where(
                and(
                    eq(tenantSchema.workflowStepRuns.runId, workflowRunId),
                    eq(tenantSchema.workflowStepRuns.stepKey, stepKey),
                ),
            )
            .limit(1);

        if (!stepRun) {
            logger.warn({ workflowRunId, stepKey }, 'Step run not found — likely already finalized');
            return;
        }

        // Ignore stale messages after retries have advanced attempt number.
        if (attempt < stepRun.attempt) {
            logger.warn(
                { workflowRunId, stepKey, messageAttempt: attempt, currentAttempt: stepRun.attempt },
                'Stale step message ignored',
            );
            return;
        }

        const startedAt = new Date();
        const [claimedStepRun] = await tenantDb
            .update(tenantSchema.workflowStepRuns)
            .set({ status: 'running', startedAt })
            .where(
                and(
                    eq(tenantSchema.workflowStepRuns.runId, workflowRunId),
                    eq(tenantSchema.workflowStepRuns.stepKey, stepKey),
                    eq(tenantSchema.workflowStepRuns.attempt, attempt),
                    eq(tenantSchema.workflowStepRuns.status, 'queued'),
                ),
            )
            .returning({
                attempt: tenantSchema.workflowStepRuns.attempt,
                maxAttempts: tenantSchema.workflowStepRuns.maxAttempts,
            });

        if (!claimedStepRun) {
            logger.warn(
                {
                    workflowRunId,
                    stepKey,
                    messageAttempt: attempt,
                    currentAttempt: stepRun.attempt,
                    currentStatus: stepRun.status,
                },
                'Workflow step message skipped because the step is no longer claimable',
            );
            return;
        }

        await tenantDb
            .update(tenantSchema.workflowRuns)
            .set({ status: 'running', startedAt: workflowRun.startedAt ?? startedAt })
            .where(eq(tenantSchema.workflowRuns.id, workflowRunId));

        const aiAgentPolicy = await loadTenantAIAgentPolicy(controlDb, tenantId);

        const toolRuntime: ToolExecutionRuntime = {
            tenantId,
            workflowRunId,
            workflowId: workflowRun.workflowId,
            stepKey,
            stepType: step.type,
            context,
            allowedOutboundDomains: extractAllowedOutboundDomains(step.config),
            aiAgentPolicy,
            tenantDb,
            enqueueMessages: async (messages) => sendWorkflowStepMessagesBatch(messages, env.sqs.workflowQueueUrl),
            resolveSecret: createSecretResolver(controlDb, tenantId),
        };

        // Execute step
        const result = await executeStep(step, context, toolRuntime);
        const stepStatus: StepRunStatus = result.success ? 'completed' : 'failed';
        const now = new Date();

        const maxAttempts = step.maxAttempts ?? claimedStepRun.maxAttempts ?? 3;

        if (!result.success && attempt < maxAttempts) {
            const nextAttempt = attempt + 1;
            const retryDelayMs = getRetryBackoffMs(step, attempt);

            await Promise.all([
                tenantDb
                    .update(tenantSchema.workflowStepRuns)
                    .set({
                        status: 'queued',
                        error: result.error ?? null,
                        attempt: nextAttempt,
                        maxAttempts,
                        startedAt: null,
                        completedAt: null,
                    })
                    .where(
                        and(
                            eq(tenantSchema.workflowStepRuns.runId, workflowRunId),
                            eq(tenantSchema.workflowStepRuns.stepKey, stepKey),
                            eq(tenantSchema.workflowStepRuns.attempt, attempt),
                            eq(tenantSchema.workflowStepRuns.status, 'running'),
                        ),
                    ),
                tenantDb.insert(tenantSchema.workflowLogs).values({
                    runId: workflowRunId,
                    level: 'warn',
                    message: `Step "${stepKey}" failed on attempt ${attempt}. Retrying attempt ${nextAttempt} in ${retryDelayMs}ms`,
                    metadata: result.error ?? null,
                }),
                sendWorkflowStepMessagesBatch(
                    [
                        {
                            tenantId,
                            workflowRunId,
                            stepKey,
                            stepType: step.type,
                            attempt: nextAttempt,
                            context,
                            delaySeconds: Math.min(Math.ceil(retryDelayMs / 1000), 900),
                        },
                    ],
                    env.sqs.workflowQueueUrl,
                ),
            ]);

            logger.warn(
                { workflowRunId, stepKey, attempt, nextAttempt, retryDelayMs },
                'Step failed and was scheduled for retry',
            );
            return;
        }

        // Persist result and log in parallel
        const safeOutput = result.output ? redactSensitive(result.output) : null;
        const safeError = result.error ? redactSensitive(result.error) : null;
        const safeMetadata = redactSensitive(result.error ?? result.output ?? null);
        await Promise.all([
            tenantDb
                .update(tenantSchema.workflowStepRuns)
                .set({ status: stepStatus, output: safeOutput, error: safeError, completedAt: now, attempt })
                .where(
                    and(
                        eq(tenantSchema.workflowStepRuns.runId, workflowRunId),
                        eq(tenantSchema.workflowStepRuns.stepKey, stepKey),
                        eq(tenantSchema.workflowStepRuns.attempt, attempt),
                        eq(tenantSchema.workflowStepRuns.status, 'running'),
                    ),
                ),
            tenantDb.insert(tenantSchema.workflowLogs).values({
                runId: workflowRunId,
                level: result.success ? 'info' : 'error',
                message: result.success
                    ? `Step "${stepKey}" completed`
                    : `Step "${stepKey}" failed: ${result.error?.message}`,
                metadata: safeMetadata,
            }),
        ]);

        if (!result.success) {
            logger.error({ stepKey, workflowRunId, error: result.error }, 'Step failed — marking run as failed');
            await tenantDb
                .update(tenantSchema.workflowRuns)
                .set({ status: 'failed', completedAt: now })
                .where(eq(tenantSchema.workflowRuns.id, workflowRunId));
            return;
        }

        // Merge step output into shared context
        const updatedContext = {
            ...(workflowRun.context as Record<string, unknown>),
            [stepKey]: result.output ?? {},
        };

        // Load all finished step statuses for DAG resolution
        const finishedSteps = await tenantDb
            .select({ stepKey: tenantSchema.workflowStepRuns.stepKey, status: tenantSchema.workflowStepRuns.status })
            .from(tenantSchema.workflowStepRuns)
            .where(eq(tenantSchema.workflowStepRuns.runId, workflowRunId));

        const activeOrFinishedStepIds = new Set(finishedSteps.map((s) => s.stepKey));

        const completedStepIds = new Set(
            finishedSteps.filter((s) => s.status === 'completed').map((s) => s.stepKey),
        );
        const failedStepIds = new Set(
            finishedSteps.filter((s) => s.status === 'failed').map((s) => s.stepKey),
        );

        const skippedStepIds = new Set(
            finishedSteps.filter((s) => s.status === 'skipped').map((s) => s.stepKey),
        );

        const blockedStepIds = collectBlockedStepsFromContext(updatedContext);

        const { nextSteps, skippedStepKeys } = resolveNextSteps(
            dag,
            activeOrFinishedStepIds,
            completedStepIds,
            failedStepIds,
            skippedStepIds,
            blockedStepIds,
        );

        if (skippedStepKeys.length > 0) {
            await tenantDb.insert(tenantSchema.workflowStepRuns).values(
                skippedStepKeys.map((id) => ({
                    runId: workflowRunId,
                    stepKey: id,
                    stepType: dag.steps.find((s) => s.id === id)?.type ?? 'condition',
                    status: 'skipped' as const,
                    attempt: 1,
                    maxAttempts: 1,
                    completedAt: now,
                })),
            ).onConflictDoNothing();
            skippedStepKeys.forEach((id) => skippedStepIds.add(id));
        }

        if (nextSteps.length > 0) {
            // Create step_run rows (idempotent) and enqueue to SQS in parallel
            await Promise.all([
                tenantDb.insert(tenantSchema.workflowStepRuns).values(
                    nextSteps.map((s) => ({
                        runId: workflowRunId,
                        stepKey: s.id,
                        stepType: s.type,
                        status: 'queued' as const,
                        maxAttempts: s.maxAttempts ?? 3,
                    })),
                ).onConflictDoNothing(),
                sendWorkflowStepMessagesBatch(
                    nextSteps.map((s) => ({
                        tenantId,
                        workflowRunId,
                        stepKey: s.id,
                        stepType: s.type,
                        attempt: 1,
                        context: updatedContext,
                    })),
                    env.sqs.workflowQueueUrl,
                ),
            ]);
            logger.info({ count: nextSteps.length, workflowRunId }, 'Enqueued next workflow steps');
        }

        if (isWorkflowComplete(dag, completedStepIds, failedStepIds, skippedStepIds)) {
            const finalStatus = getFinalWorkflowStatus(failedStepIds);
            await tenantDb
                .update(tenantSchema.workflowRuns)
                .set({ status: finalStatus, completedAt: now, context: updatedContext })
                .where(eq(tenantSchema.workflowRuns.id, workflowRunId));
            logger.info({ workflowRunId, status: finalStatus }, 'Workflow run completed');
        } else {
            await tenantDb
                .update(tenantSchema.workflowRuns)
                .set({ context: updatedContext })
                .where(eq(tenantSchema.workflowRuns.id, workflowRunId));
        }
    } catch (error) {
        logger.error({ workflowRunId, stepKey, error }, 'Unhandled error processing workflow step');
        Sentry.withScope((scope) => {
            scope.setTag('subsystem', 'workflow-step');
            scope.setTag('tenantId', tenantId);
            scope.setContext('workflow', {
                workflowRunId,
                stepKey,
                attempt,
            });
            Sentry.captureException(error);
        });
        throw error; // re-throw so SQS consumer leaves message in queue for retry
    }
}

function extractAllowedOutboundDomains(config: Record<string, unknown>): string[] {
    const value = config['allowedOutboundDomains'];
    if (!Array.isArray(value)) return [];
    return value
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => entry.trim().toLowerCase())
        .filter((entry) => entry.length > 0);
}

function getRetryBackoffMs(step: WorkflowDAG['steps'][number], attempt: number): number {
    const base = step.backoffMs ?? 1000;
    const exponential = base * Math.pow(2, Math.max(attempt - 1, 0));
    return Math.min(exponential, 900_000);
}

function collectBlockedStepsFromContext(context: Record<string, unknown>): Set<string> {
    const blocked = new Set<string>();
    for (const value of Object.values(context)) {
        if (!value || typeof value !== 'object') continue;
        const maybeSkip = (value as Record<string, unknown>)['__skipSteps'];
        if (!Array.isArray(maybeSkip)) continue;
        for (const stepId of maybeSkip) {
            if (typeof stepId === 'string' && stepId.length > 0) {
                blocked.add(stepId);
            }
        }
    }
    return blocked;
}

/**
 * Handle a workflow step message that exhausted retries and landed on the DLQ.
 */
async function handleDlqMessage(
    message: WorkflowStepMessage,
    controlDb: ReturnType<typeof createControlDb>,
): Promise<void> {
    const { tenantId, workflowRunId, stepKey } = message;

    const connString = await getDecryptedTenantConnString(controlDb, tenantId);
    if (!connString) {
        logger.error({ tenantId, workflowRunId, stepKey }, 'DLQ: tenant connection not found — cannot mark step failed');
        return;
    }

    const tenantDb = getTenantDb(connString, tenantId);

    try {
        const now = new Date();

        await Promise.all([
            tenantDb
                .update(tenantSchema.workflowStepRuns)
                .set({ status: 'failed', error: 'Step failed after exhausting all retries', completedAt: now })
                .where(
                    and(
                        eq(tenantSchema.workflowStepRuns.runId, workflowRunId),
                        eq(tenantSchema.workflowStepRuns.stepKey, stepKey),
                    ),
                ),
            tenantDb.insert(tenantSchema.workflowLogs).values({
                runId: workflowRunId,
                level: 'error',
                message: `Step "${stepKey}" exhausted all retries and was moved to the DLQ`,
            }),
        ]);

        await tenantDb
            .update(tenantSchema.workflowRuns)
            .set({ status: 'failed', completedAt: now })
            .where(
                and(
                    eq(tenantSchema.workflowRuns.id, workflowRunId),
                    eq(tenantSchema.workflowRuns.status, 'running'),
                ),
            );

        logger.warn({ workflowRunId, stepKey, tenantId }, 'DLQ: step marked failed, run set to failed');
    } catch (err) {
        logger.error({ err, workflowRunId, stepKey }, 'DLQ: failed to update run status');
    }
}

async function skipOpenStepsForCancelledRun(
    tenantDb: ReturnType<typeof getTenantDb>,
    workflowRunId: string,
): Promise<void> {
    await tenantDb
        .update(tenantSchema.workflowStepRuns)
        .set({ status: 'skipped', completedAt: new Date() })
        .where(
            and(
                eq(tenantSchema.workflowStepRuns.runId, workflowRunId),
                eq(tenantSchema.workflowStepRuns.status, 'queued'),
            ),
        );
}

/**
 * Graceful shutdown
 */
const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down workflow worker...');
    try {
        await stopWorkerHealthServer(healthServer);
        healthServer = null;
    } catch (err) {
        logger.warn({ err }, 'Error stopping health server');
    }
    try {
        await closeQuotaRedis();
    } catch (err) {
        logger.warn({ err }, 'Error during quota Redis shutdown');
    }
    try {
        await Sentry.flush(2000);
    } catch (err) {
        logger.warn({ err }, 'Error flushing Sentry during shutdown');
    }
    try {
        await shutdownOtel();
    } catch (err) {
        logger.warn({ err }, 'Error shutting down OpenTelemetry during shutdown');
    }
    process.exit(0);
};

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

// Never let an unhandled async error silently kill the worker. Log it with
// full context so Sentry picks it up, then exit so the orchestrator
// (ECS/k8s/docker) can restart a clean process.
process.on('unhandledRejection', (reason, promise) => {
    Sentry.captureException(reason);
    logger.fatal({ reason, promise }, 'Unhandled promise rejection — exiting');
    void Sentry.flush(2000).finally(() => process.exit(1));
});

process.on('uncaughtException', (error) => {
    Sentry.captureException(error);
    logger.fatal({ err: error }, 'Uncaught exception — exiting');
    void Sentry.flush(2000).finally(() => process.exit(1));
});

// Start worker
main().catch((error) => {
    logger.error({ error }, 'Worker startup failed');
    console.error('Worker startup raw error:', error);
    process.exit(1);
});
