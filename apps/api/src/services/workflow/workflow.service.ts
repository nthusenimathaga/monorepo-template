import { eq, desc, and, or } from 'drizzle-orm';
import type { TenantDb } from '../../db/tenant/client.js';
import { tenantSchema } from '@neon-monorepo/db';
import type { WorkflowDAG } from '../../types/workflow.js';

// --- Workflow CRUD ---

export async function listWorkflows(
    tenantDb: TenantDb,
    opts: { limit: number; offset: number },
) {
    return tenantDb
        .select()
        .from(tenantSchema.workflows)
        .orderBy(desc(tenantSchema.workflows.createdAt))
        .limit(opts.limit)
        .offset(opts.offset);
}

export async function getWorkflowById(tenantDb: TenantDb, workflowId: string) {
    const [workflow] = await tenantDb
        .select()
        .from(tenantSchema.workflows)
        .where(eq(tenantSchema.workflows.id, workflowId))
        .limit(1);

    return workflow ?? null;
}

export async function createWorkflow(
    tenantDb: TenantDb,
    data: { name: string; description?: string; createdBy?: string },
) {
    const [workflow] = await tenantDb
        .insert(tenantSchema.workflows)
        .values({ name: data.name, description: data.description, createdBy: data.createdBy })
        .returning();
    return workflow!;
}

export async function updateWorkflow(
    tenantDb: TenantDb,
    workflowId: string,
    data: { name?: string; description?: string; status?: 'draft' | 'active' | 'archived' },
) {
    const [updated] = await tenantDb
        .update(tenantSchema.workflows)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(tenantSchema.workflows.id, workflowId))
        .returning();
    return updated ?? null;
}

export async function softDeleteWorkflow(tenantDb: TenantDb, workflowId: string) {
    const [updated] = await tenantDb
        .update(tenantSchema.workflows)
        .set({ status: 'archived', updatedAt: new Date() })
        .where(eq(tenantSchema.workflows.id, workflowId))
        .returning();
    return updated ?? null;
}

// --- Workflow Versions ---

export async function listWorkflowVersions(tenantDb: TenantDb, workflowId: string) {
    return tenantDb
        .select()
        .from(tenantSchema.workflowVersions)
        .where(eq(tenantSchema.workflowVersions.workflowId, workflowId))
        .orderBy(desc(tenantSchema.workflowVersions.version));
}

export async function getPublishedVersion(tenantDb: TenantDb, workflowId: string) {
    const [version] = await tenantDb
        .select()
        .from(tenantSchema.workflowVersions)
        .where(
            and(
                eq(tenantSchema.workflowVersions.workflowId, workflowId),
                eq(tenantSchema.workflowVersions.isPublished, true),
            ),
        )
        .orderBy(desc(tenantSchema.workflowVersions.version))
        .limit(1);

    return version ?? null;
}

export async function createWorkflowVersion(
    tenantDb: TenantDb,
    workflowId: string,
    dag: WorkflowDAG,
) {
    // Calculate next version number
    const existing = await tenantDb
        .select({ version: tenantSchema.workflowVersions.version })
        .from(tenantSchema.workflowVersions)
        .where(eq(tenantSchema.workflowVersions.workflowId, workflowId))
        .orderBy(desc(tenantSchema.workflowVersions.version))
        .limit(1);

    const nextVersion = (existing[0]?.version ?? 0) + 1;

    const [version] = await tenantDb
        .insert(tenantSchema.workflowVersions)
        .values({ workflowId, version: nextVersion, dag })
        .returning();

    return version!;
}

export async function publishWorkflowVersion(tenantDb: TenantDb, versionId: string) {
    // Fetch the version first to get its workflowId
    const [target] = await tenantDb
        .select({ id: tenantSchema.workflowVersions.id, workflowId: tenantSchema.workflowVersions.workflowId })
        .from(tenantSchema.workflowVersions)
        .where(eq(tenantSchema.workflowVersions.id, versionId))
        .limit(1);

    if (!target) return null;

    // Atomically unpublish all other versions for this workflow and publish the target
    return tenantDb.transaction(async (tx) => {
        await tx
            .update(tenantSchema.workflowVersions)
            .set({ isPublished: false })
            .where(
                and(
                    eq(tenantSchema.workflowVersions.workflowId, target.workflowId),
                    eq(tenantSchema.workflowVersions.isPublished, true),
                ),
            );

        const [published] = await tx
            .update(tenantSchema.workflowVersions)
            .set({ isPublished: true })
            .where(eq(tenantSchema.workflowVersions.id, versionId))
            .returning();

        return published ?? null;
    });
}

// --- Workflow Runs ---

export async function listWorkflowRuns(
    tenantDb: TenantDb,
    workflowId: string,
    opts: { limit: number; offset: number },
) {
    return tenantDb
        .select()
        .from(tenantSchema.workflowRuns)
        .where(eq(tenantSchema.workflowRuns.workflowId, workflowId))
        .orderBy(desc(tenantSchema.workflowRuns.createdAt))
        .limit(opts.limit)
        .offset(opts.offset);
}

export async function getWorkflowRun(tenantDb: TenantDb, runId: string) {
    const [run] = await tenantDb
        .select()
        .from(tenantSchema.workflowRuns)
        .where(eq(tenantSchema.workflowRuns.id, runId))
        .limit(1);

    return run ?? null;
}

export async function getWorkflowRunSteps(tenantDb: TenantDb, runId: string) {
    return tenantDb
        .select()
        .from(tenantSchema.workflowStepRuns)
        .where(eq(tenantSchema.workflowStepRuns.runId, runId))
        .orderBy(tenantSchema.workflowStepRuns.createdAt);
}

export async function getWorkflowRunLogs(
    tenantDb: TenantDb,
    runId: string,
    opts: { limit: number; offset: number },
) {
    return tenantDb
        .select()
        .from(tenantSchema.workflowLogs)
        .where(eq(tenantSchema.workflowLogs.runId, runId))
        .orderBy(tenantSchema.workflowLogs.createdAt)
        .limit(opts.limit)
        .offset(opts.offset);
}

export async function cancelWorkflowRun(tenantDb: TenantDb, runId: string) {
    const [updated] = await tenantDb
        .update(tenantSchema.workflowRuns)
        .set({ status: 'cancelled', completedAt: new Date() })
        .where(
            and(
                eq(tenantSchema.workflowRuns.id, runId),
                // Only cancel runs that are still in-progress
                or(
                    eq(tenantSchema.workflowRuns.status, 'pending'),
                    eq(tenantSchema.workflowRuns.status, 'running'),
                ),
            ),
        )
        .returning();
    return updated ?? null;
}
