import { tenantSchema } from '@neon-monorepo/db';
import { sendWorkflowStepMessagesBatch } from '@neon-monorepo/sqs';
import { and, eq } from 'drizzle-orm';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import type { TenantDb } from '../../db/tenant/client.js';
import { getPublishedVersion } from './workflow.service.js';
import type { WorkflowDAG } from '../../types/workflow.js';

export interface TriggerWorkflowOptions {
    workflowId: string;
    tenantId: string;
    tenantDb: TenantDb;
    payload?: Record<string, unknown>;
    versionId?: string; // explicit version override; defaults to published version
    triggeredBy?: string; // userId
    triggerType?: 'manual' | 'scheduled' | 'webhook' | 'api';
}

export interface TriggerWorkflowResult {
    workflowRunId: string;
    stepCount: number;
    status: 'pending';
}

/**
 * Trigger a workflow run:
 * 1. Resolve version (explicit or published)
 * 2. Create workflow_run row
 * 3. Create step_run rows for initial steps (no dependencies)
 * 4. Send initial step messages to SQS
 */
export async function triggerWorkflow(opts: TriggerWorkflowOptions): Promise<TriggerWorkflowResult> {
    const {
        workflowId,
        tenantId,
        tenantDb,
        payload = {},
        versionId,
        triggerType = 'manual',
    } = opts;

    // Resolve version
    let version;
    if (versionId) {
        const [found] = await tenantDb
            .select()
            .from(tenantSchema.workflowVersions)
            .where(
                and(
                    eq(tenantSchema.workflowVersions.id, versionId),
                    eq(tenantSchema.workflowVersions.workflowId, workflowId),
                ),
            )
            .limit(1);
        version = found;
    } else {
        version = await getPublishedVersion(tenantDb, workflowId);
    }

    if (!version) {
        throw new TriggerError(
            'NO_PUBLISHED_VERSION',
            'No published version found for this workflow. Publish a version before triggering.',
        );
    }

    if (versionId && !version.isPublished) {
        throw new TriggerError(
            'VERSION_NOT_PUBLISHED',
            'Cannot trigger an unpublished workflow version. Publish it first.',
        );
    }

    const dag = version.dag as unknown as WorkflowDAG;

    if (!dag.steps || dag.steps.length === 0) {
        throw new TriggerError('EMPTY_DAG', 'Workflow has no steps defined.');
    }

    // Initial steps: steps with no dependencies (or empty dependsOn)
    const initialSteps = dag.steps.filter(
        (s) => !s.dependsOn || s.dependsOn.length === 0,
    );

    if (initialSteps.length === 0) {
        throw new TriggerError('NO_INITIAL_STEPS', 'Workflow DAG has no starting steps (all steps have dependencies).');
    }

    // Create the workflow run
    const [workflowRun] = await tenantDb
        .insert(tenantSchema.workflowRuns)
        .values({
            workflowId,
            versionId: version.id,
            status: 'pending',
            triggerType,
            triggerPayload: payload,
            context: {},
        })
        .returning();

    if (!workflowRun) {
        throw new Error('Failed to create workflow run');
    }

    // Create step_run rows for initial steps
    await tenantDb.insert(tenantSchema.workflowStepRuns).values(
        initialSteps.map((s) => ({
            runId: workflowRun.id,
            stepKey: s.id,
            stepType: s.type,
            status: 'queued' as const,
            input: payload,
            maxAttempts: s.maxAttempts ?? 3,
        })),
    );

    // Enqueue initial steps to SQS
    await sendWorkflowStepMessagesBatch(
        initialSteps.map((s) => ({
            tenantId,
            workflowRunId: workflowRun.id,
            stepKey: s.id,
            stepType: s.type,
            attempt: 1,
            context: { trigger: payload },
        })),
        env.sqs.workflowQueueUrl,
    );

    logger.info(
        { workflowId, workflowRunId: workflowRun.id, initialStepCount: initialSteps.length },
        'Workflow run triggered',
    );

    return {
        workflowRunId: workflowRun.id,
        stepCount: dag.steps.length,
        status: 'pending',
    };
}

export class TriggerError extends Error {
    constructor(
        public readonly code: string,
        message: string,
    ) {
        super(message);
        this.name = 'TriggerError';
    }
}
