/**
 * Ops service — thin DB query helpers powering the /api/ops/* endpoints.
 *
 * All functions are pure DB queries (no side effects), keyed by tenant DB so
 * tests can inject a local Drizzle client easily.
 */

import { and, count, desc, eq, gte, sql } from 'drizzle-orm';
import type { TenantDb } from '../../db/tenant/client.js';
import { tenantSchema } from '@neon-monorepo/db';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type RunStatsWindow = '24h' | '7d' | '30d';

export interface RunsByStatus {
    total: number;
    pending: number;
    running: number;
    completed: number;
    failed: number;
    cancelled: number;
}

export interface TopFailingWorkflow {
    workflowId: string;
    failedCount: number;
}

export interface RunStatsResult {
    window: RunStatsWindow;
    runs: RunsByStatus;
    topFailing: TopFailingWorkflow[];
}

export interface WorkflowCountsResult {
    total: number;
    draft: number;
    active: number;
    archived: number;
}

export interface RateLimitHitsResult {
    windowHours: number;
    count: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function windowToHours(window: RunStatsWindow): number {
    if (window === '24h') return 24;
    if (window === '7d') return 7 * 24;
    return 30 * 24;
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/**
 * Aggregate workflow run counts by status for the given time window.
 * Also returns the top 5 workflows with the most failed runs in the window.
 */
export async function getRunStats(
    tenantDb: TenantDb,
    window: RunStatsWindow,
): Promise<RunStatsResult> {
    const hours = windowToHours(window);
    const since = new Date(Date.now() - hours * 60 * 60 * 1000);

    const rows = await tenantDb
        .select({
            status: tenantSchema.workflowRuns.status,
            cnt: count().mapWith(Number),
        })
        .from(tenantSchema.workflowRuns)
        .where(gte(tenantSchema.workflowRuns.createdAt, since))
        .groupBy(tenantSchema.workflowRuns.status);

    const byStatus: RunsByStatus = {
        total: 0,
        pending: 0,
        running: 0,
        completed: 0,
        failed: 0,
        cancelled: 0,
    };

    for (const row of rows) {
        const n = row.cnt;
        byStatus.total += n;
        if (row.status === 'pending') byStatus.pending = n;
        else if (row.status === 'running') byStatus.running = n;
        else if (row.status === 'completed') byStatus.completed = n;
        else if (row.status === 'failed') byStatus.failed = n;
        else if (row.status === 'cancelled') byStatus.cancelled = n;
    }

    const topFailing = await tenantDb
        .select({
            workflowId: tenantSchema.workflowRuns.workflowId,
            failedCount: count().mapWith(Number),
        })
        .from(tenantSchema.workflowRuns)
        .where(
            and(
                gte(tenantSchema.workflowRuns.createdAt, since),
                eq(tenantSchema.workflowRuns.status, 'failed'),
            ),
        )
        .groupBy(tenantSchema.workflowRuns.workflowId)
        .orderBy(desc(sql`count(*)`))
        .limit(5);

    return {
        window,
        runs: byStatus,
        topFailing: topFailing.map((r) => ({
            workflowId: r.workflowId,
            failedCount: r.failedCount,
        })),
    };
}

/**
 * Count workflows grouped by status.
 */
export async function getWorkflowCounts(tenantDb: TenantDb): Promise<WorkflowCountsResult> {
    const rows = await tenantDb
        .select({
            status: tenantSchema.workflows.status,
            cnt: count().mapWith(Number),
        })
        .from(tenantSchema.workflows)
        .groupBy(tenantSchema.workflows.status);

    const result: WorkflowCountsResult = { total: 0, draft: 0, active: 0, archived: 0 };
    for (const row of rows) {
        result.total += row.cnt;
        if (row.status === 'draft') result.draft = row.cnt;
        else if (row.status === 'active') result.active = row.cnt;
        else if (row.status === 'archived') result.archived = row.cnt;
    }
    return result;
}

/**
 * Count communication_logs rows whose status is 'rate_limited' within the
 * last `windowHours` hours. Rate-limit events are recorded when the messaging
 * layer hits a provider rate limit (status = 'rate_limited').
 */
export async function getRateLimitHits(
    tenantDb: TenantDb,
    windowHours: number,
): Promise<RateLimitHitsResult> {
    const since = new Date(Date.now() - windowHours * 60 * 60 * 1000);

    const [row] = await tenantDb
        .select({ cnt: count().mapWith(Number) })
        .from(tenantSchema.communicationLogs)
        .where(
            and(
                eq(tenantSchema.communicationLogs.status, 'failed'),
                gte(tenantSchema.communicationLogs.createdAt, since),
                // Rate-limit events have metadata.stage = 'rate_limit'
                sql`${tenantSchema.communicationLogs.metadata}->>'stage' = 'rate_limit'`,
            ),
        );

    return { windowHours, count: row?.cnt ?? 0 };
}
