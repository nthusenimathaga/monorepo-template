/**
 * Scheduler adapter (Phase 5 — Cron triggers).
 *
 * The API owns the lifecycle of cron-based workflow triggers. When a tenant
 * creates a `cron` trigger, we insert a row into `workflow_triggers` and
 * then provision a schedule with the scheduler adapter so the external
 * scheduler (AWS EventBridge Scheduler in production) fires periodic
 * messages onto the dedicated SQS trigger queue.
 *
 * This module intentionally keeps AWS out of the runtime dependency graph:
 * the concrete EventBridge client is injected by the caller (or an
 * environment bootstrap), and tests can supply an in-memory mock via
 * {@link InMemorySchedulerAdapter}.
 *
 * Target contract: the scheduler must deliver a message shaped as
 * {@link CronTriggerPayload} onto the SQS trigger queue. The payload is
 * consumed by the trigger dispatcher (see `trigger-dispatcher.service.ts`).
 */

import type { TriggerQueueMessage } from '@neon-monorepo/sqs';

export interface CronTriggerPayload {
    kind: 'cron';
    tenantId: string;
    workflowId: string;
    triggerId: string;
}

/**
 * Stable name used by the scheduler provider to identify a schedule. A
 * single tenant's triggerId is globally unique; including the tenant in the
 * prefix makes the scheduler console easier to read and prevents namespace
 * collisions if providers are ever tenant-partitioned.
 */
export function buildScheduleName(tenantId: string, triggerId: string): string {
    // EventBridge schedule names: 1-64 chars, alphanumerics + `-_.`.
    // Use a short prefix + the full UUIDs joined with `_`.
    const safe = (s: string) => s.replace(/[^a-zA-Z0-9_.-]/g, '-');
    return `wf_${safe(tenantId)}_${safe(triggerId)}`.slice(0, 64);
}

export interface CreateScheduleInput {
    name: string;
    scheduleExpression: string;
    payload: CronTriggerPayload;
}

export interface UpdateScheduleInput {
    name: string;
    scheduleExpression?: string;
    enabled?: boolean;
}

/**
 * Minimal adapter contract. Concrete implementations may throw on failure;
 * the trigger service compensates for a mid-flow failure by deleting the DB
 * row (see `workflow-trigger-admin.service.ts`).
 */
export interface SchedulerAdapter {
    createSchedule(input: CreateScheduleInput): Promise<void>;
    updateSchedule(input: UpdateScheduleInput): Promise<void>;
    deleteSchedule(name: string): Promise<void>;
    /**
     * List every schedule the adapter currently manages. Optional because
     * the no-op/logging adapters cannot answer truthfully. Used by the
     * Phase 8 reconciler to detect drift between DB rows and the
     * scheduler provider. Returns enough info to compare against a DB row
     * (name + expression + enabled state).
     */
    listSchedules?(): Promise<ListedSchedule[]>;
}

export interface ListedSchedule {
    name: string;
    expression: string;
    enabled: boolean;
}

/**
 * No-op adapter used in development and in environments where the scheduler
 * provider is not yet configured. Logs a warning per call so misconfiguration
 * is visible but does not block API traffic.
 */
export class LoggingSchedulerAdapter implements SchedulerAdapter {
    constructor(
        private readonly log?: {
            warn?: (obj: Record<string, unknown>, msg: string) => void;
        },
    ) { }

    async createSchedule(input: CreateScheduleInput): Promise<void> {
        this.log?.warn?.(
            { scheduleName: input.name, expression: input.scheduleExpression },
            'SchedulerAdapter: createSchedule called but no provider is configured',
        );
    }

    async updateSchedule(input: UpdateScheduleInput): Promise<void> {
        this.log?.warn?.(
            { scheduleName: input.name },
            'SchedulerAdapter: updateSchedule called but no provider is configured',
        );
    }

    async deleteSchedule(name: string): Promise<void> {
        this.log?.warn?.(
            { scheduleName: name },
            'SchedulerAdapter: deleteSchedule called but no provider is configured',
        );
    }
}

/**
 * In-memory scheduler for tests. Records every call and exposes helpers to
 * inspect the current schedule set.
 */
export class InMemorySchedulerAdapter implements SchedulerAdapter {
    public readonly calls: Array<
        | { op: 'create'; input: CreateScheduleInput }
        | { op: 'update'; input: UpdateScheduleInput }
        | { op: 'delete'; name: string }
    > = [];
    public readonly schedules = new Map<
        string,
        { expression: string; enabled: boolean; payload: CronTriggerPayload }
    >();

    constructor(private readonly failures: { create?: boolean; update?: boolean; delete?: boolean } = {}) { }

    async createSchedule(input: CreateScheduleInput): Promise<void> {
        this.calls.push({ op: 'create', input });
        if (this.failures.create) throw new Error('scheduler create failed');
        this.schedules.set(input.name, {
            expression: input.scheduleExpression,
            enabled: true,
            payload: input.payload,
        });
    }

    async updateSchedule(input: UpdateScheduleInput): Promise<void> {
        this.calls.push({ op: 'update', input });
        if (this.failures.update) throw new Error('scheduler update failed');
        const cur = this.schedules.get(input.name);
        if (!cur) return;
        this.schedules.set(input.name, {
            expression: input.scheduleExpression ?? cur.expression,
            enabled: input.enabled ?? cur.enabled,
            payload: cur.payload,
        });
    }

    async deleteSchedule(name: string): Promise<void> {
        this.calls.push({ op: 'delete', name });
        if (this.failures.delete) throw new Error('scheduler delete failed');
        this.schedules.delete(name);
    }

    async listSchedules(): Promise<ListedSchedule[]> {
        return Array.from(this.schedules.entries()).map(([name, s]) => ({
            name,
            expression: s.expression,
            enabled: s.enabled,
        }));
    }

    /**
     * Simulate the scheduler firing a cron trigger. Returns a
     * {@link TriggerQueueMessage} shaped exactly like the one the production
     * scheduler target would drop onto the SQS trigger queue.
     */
    simulateFire(name: string, outboxEventId = 'mem-schedule-fire'): TriggerQueueMessage | null {
        const sched = this.schedules.get(name);
        if (!sched || !sched.enabled) return null;
        return {
            tenantId: sched.payload.tenantId,
            outboxEventId,
            kind: 'cron',
            eventType: 'workflow.trigger',
            aggregateType: 'workflow',
            aggregateId: sched.payload.workflowId,
            payload: { ...sched.payload },
            createdAt: new Date().toISOString(),
        };
    }
}
