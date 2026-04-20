/**
 * Scheduler reconciler (Phase 8 hardening).
 *
 * EventBridge Scheduler is the source of truth for firing cron triggers,
 * but `workflow_triggers` is the source of truth for *which* cron triggers
 * should exist. Drift between the two is invisible to the hot path — a
 * tenant's trigger row can exist with no corresponding schedule (and
 * therefore never fires), or a schedule can linger after its DB row is
 * deleted (and therefore fires into a workflow that no longer accepts it).
 *
 * This module computes the difference without making any mutations. The
 * caller decides whether to auto-heal or page on-call; defaulting to a
 * read-only report matches the Phase 8 guidance around "operational
 * safety" — we surface drift first and remediate under human supervision.
 *
 * Inputs:
 *   - `expected`: the desired schedules, derived from DB cron trigger
 *     rows (one per enabled `workflow_triggers.type = 'cron'`).
 *   - `actual`: the adapter's current view (typically `listSchedules()`).
 *
 * Outputs:
 *   - `missing`: schedules present in DB but not in the adapter — these
 *     are the tenants whose triggers never fire.
 *   - `orphaned`: schedules present in the adapter but not in DB — these
 *     fire into nothing (or worse, into a reused triggerId).
 *   - `drifted`: schedules present on both sides with mismatched
 *     expression or enabled state.
 */

import type { ListedSchedule, SchedulerAdapter } from './scheduler.service.js';

export interface ExpectedSchedule {
    /** Deterministic schedule name; must match the adapter side. */
    name: string;
    /** Cron expression stored alongside the workflow trigger row. */
    expression: string;
    /** Whether the trigger is enabled. Disabled triggers should be disabled schedules, not missing. */
    enabled: boolean;
    /** The DB row id — echoed into the report so operators can jump to the record. */
    triggerId: string;
    /** Tenant that owns the trigger — useful context when paging. */
    tenantId: string;
}

export interface ReconciliationReport {
    /** Present in DB, missing from adapter. */
    missing: ExpectedSchedule[];
    /** Present in adapter, missing from DB. */
    orphaned: ListedSchedule[];
    /** Present in both, but state differs. */
    drifted: Array<{
        name: string;
        expected: { expression: string; enabled: boolean };
        actual: { expression: string; enabled: boolean };
        expectedTriggerId: string;
        expectedTenantId: string;
    }>;
    /** Totals for quick alarm threshold comparison. */
    totals: {
        expected: number;
        actual: number;
        missing: number;
        orphaned: number;
        drifted: number;
    };
}

/**
 * Pure compare function — no IO, trivial to test exhaustively.
 */
export function computeReconciliation(
    expected: ExpectedSchedule[],
    actual: ListedSchedule[],
): ReconciliationReport {
    const expectedByName = new Map<string, ExpectedSchedule>();
    for (const row of expected) expectedByName.set(row.name, row);
    const actualByName = new Map<string, ListedSchedule>();
    for (const row of actual) actualByName.set(row.name, row);

    const missing: ExpectedSchedule[] = [];
    const drifted: ReconciliationReport['drifted'] = [];
    for (const [name, exp] of expectedByName) {
        const act = actualByName.get(name);
        if (!act) {
            missing.push(exp);
            continue;
        }
        if (act.expression !== exp.expression || act.enabled !== exp.enabled) {
            drifted.push({
                name,
                expected: { expression: exp.expression, enabled: exp.enabled },
                actual: { expression: act.expression, enabled: act.enabled },
                expectedTriggerId: exp.triggerId,
                expectedTenantId: exp.tenantId,
            });
        }
    }

    const orphaned: ListedSchedule[] = [];
    for (const [name, act] of actualByName) {
        if (!expectedByName.has(name)) orphaned.push(act);
    }

    return {
        missing,
        orphaned,
        drifted,
        totals: {
            expected: expected.length,
            actual: actual.length,
            missing: missing.length,
            orphaned: orphaned.length,
            drifted: drifted.length,
        },
    };
}

export interface ReconcileOptions {
    adapter: SchedulerAdapter;
    expected: ExpectedSchedule[];
}

/**
 * Wrapper that fetches the actual state from the adapter and computes the
 * report. Throws when the adapter does not implement `listSchedules` —
 * configured environments that can't list should not run the reconciler.
 */
export async function reconcileSchedules(opts: ReconcileOptions): Promise<ReconciliationReport> {
    if (!opts.adapter.listSchedules) {
        throw new Error('SchedulerAdapter does not implement listSchedules()');
    }
    const actual = await opts.adapter.listSchedules();
    return computeReconciliation(opts.expected, actual);
}
