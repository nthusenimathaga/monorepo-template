/**
 * Workflow Triggers service (Phase 5).
 *
 * Manages the lifecycle of `workflow_triggers` rows:
 *  - cron — creates a DB row AND provisions an EventBridge schedule.
 *  - webhook — creates a DB row; the public `/webhooks/:path` endpoint fires.
 *  - record_created / record_updated — DB row only; the outbox publisher
 *    fans out `record.*` events and the dispatcher matches against rows.
 *
 * For cron triggers the DB write and the scheduler provisioning are best
 * kept atomic from the caller's perspective. We use a "compensating delete"
 * strategy: DB insert first (rollback on any failure), then the scheduler
 * call; if the scheduler fails we delete the DB row and surface the error.
 */

import { and, eq, isNotNull, inArray } from 'drizzle-orm';
import { tenantSchema } from '@neon-monorepo/db';
import type {
    WorkflowTriggerCreateInput,
    WorkflowTriggerUpdateInput,
} from '@neon-monorepo/workflow-contracts';
import type { TenantDb } from '../../db/tenant/client.js';
import {
    buildScheduleName,
    type SchedulerAdapter,
} from '../scheduler/scheduler.service.js';

export class WorkflowTriggerError extends Error {
    constructor(
        public code:
            | 'WORKFLOW_NOT_FOUND'
            | 'COLLECTION_NOT_FOUND'
            | 'TRIGGER_NOT_FOUND'
            | 'DUPLICATE_WEBHOOK_PATH'
            | 'SCHEDULER_FAILED',
        message: string,
    ) {
        super(message);
        this.name = 'WorkflowTriggerError';
    }
}

type TriggerRow = typeof tenantSchema.workflowTriggers.$inferSelect;

export interface CreateWorkflowTriggerDeps {
    scheduler: SchedulerAdapter;
    tenantId: string;
}

export async function listWorkflowTriggers(
    db: TenantDb,
    filters: { workflowId?: string; triggerType?: string } = {},
): Promise<TriggerRow[]> {
    const conditions = [];
    if (filters.workflowId) {
        conditions.push(eq(tenantSchema.workflowTriggers.workflowId, filters.workflowId));
    }
    if (filters.triggerType) {
        conditions.push(
            eq(
                tenantSchema.workflowTriggers.triggerType,
                filters.triggerType as TriggerRow['triggerType'],
            ),
        );
    }
    const where = conditions.length === 0
        ? undefined
        : conditions.length === 1
            ? conditions[0]
            : and(...conditions);
    const q = db.select().from(tenantSchema.workflowTriggers);
    return where ? q.where(where) : q;
}

export async function getWorkflowTrigger(
    db: TenantDb,
    triggerId: string,
): Promise<TriggerRow | null> {
    const [row] = await db
        .select()
        .from(tenantSchema.workflowTriggers)
        .where(eq(tenantSchema.workflowTriggers.id, triggerId))
        .limit(1);
    return row ?? null;
}

export async function createWorkflowTrigger(
    db: TenantDb,
    input: WorkflowTriggerCreateInput,
    deps: CreateWorkflowTriggerDeps,
): Promise<TriggerRow> {
    // Validate referenced workflow/collection exist.
    const [wf] = await db
        .select({ id: tenantSchema.workflows.id })
        .from(tenantSchema.workflows)
        .where(eq(tenantSchema.workflows.id, input.workflowId))
        .limit(1);
    if (!wf) throw new WorkflowTriggerError('WORKFLOW_NOT_FOUND', 'Workflow not found');

    if (input.collectionId) {
        const [col] = await db
            .select({ id: tenantSchema.collections.id })
            .from(tenantSchema.collections)
            .where(eq(tenantSchema.collections.id, input.collectionId))
            .limit(1);
        if (!col) throw new WorkflowTriggerError('COLLECTION_NOT_FOUND', 'Collection not found');
    }

    // Insert the DB row first so we always have a durable record of the
    // intended state. If the scheduler call later fails, we compensate with
    // a DELETE below.
    let row: TriggerRow;
    try {
        const [inserted] = await db
            .insert(tenantSchema.workflowTriggers)
            .values({
                workflowId: input.workflowId,
                triggerType: input.triggerType,
                isEnabled: input.isEnabled,
                scheduleExpression: input.scheduleExpression ?? null,
                collectionId: input.collectionId ?? null,
                fieldFilter: input.fieldFilter ?? null,
                webhookPath: input.webhookPath ?? null,
                secretKeyRef: input.secretKeyRef ?? null,
            })
            .returning();
        if (!inserted) throw new Error('Trigger insert returned no row');
        row = inserted;
    } catch (err) {
        if (isUniqueViolation(err, 'workflow_triggers_webhook_path_uidx')) {
            throw new WorkflowTriggerError(
                'DUPLICATE_WEBHOOK_PATH',
                `Webhook path '${input.webhookPath}' is already in use`,
            );
        }
        throw err;
    }

    // For cron triggers, provision the external schedule and persist its
    // provider-assigned name. Failures compensate by deleting the row.
    if (row.triggerType === 'cron' && row.scheduleExpression) {
        const name = buildScheduleName(deps.tenantId, row.id);
        try {
            await deps.scheduler.createSchedule({
                name,
                scheduleExpression: row.scheduleExpression,
                payload: {
                    kind: 'cron',
                    tenantId: deps.tenantId,
                    workflowId: row.workflowId,
                    triggerId: row.id,
                },
            });
            const [updated] = await db
                .update(tenantSchema.workflowTriggers)
                .set({ eventbridgeScheduleName: name, updatedAt: new Date() })
                .where(eq(tenantSchema.workflowTriggers.id, row.id))
                .returning();
            row = updated ?? row;
        } catch (err) {
            await db
                .delete(tenantSchema.workflowTriggers)
                .where(eq(tenantSchema.workflowTriggers.id, row.id));
            throw new WorkflowTriggerError(
                'SCHEDULER_FAILED',
                `Failed to provision schedule: ${err instanceof Error ? err.message : String(err)}`,
            );
        }
    }

    return row;
}

export async function updateWorkflowTrigger(
    db: TenantDb,
    triggerId: string,
    input: WorkflowTriggerUpdateInput,
    deps: CreateWorkflowTriggerDeps,
): Promise<TriggerRow> {
    const existing = await getWorkflowTrigger(db, triggerId);
    if (!existing) throw new WorkflowTriggerError('TRIGGER_NOT_FOUND', 'Trigger not found');

    const patch: Partial<TriggerRow> = { updatedAt: new Date() };
    if (input.isEnabled !== undefined) patch.isEnabled = input.isEnabled;
    if (input.scheduleExpression !== undefined) patch.scheduleExpression = input.scheduleExpression;
    if (input.fieldFilter !== undefined) patch.fieldFilter = input.fieldFilter;
    if (input.secretKeyRef !== undefined) patch.secretKeyRef = input.secretKeyRef;

    const [updated] = await db
        .update(tenantSchema.workflowTriggers)
        .set(patch)
        .where(eq(tenantSchema.workflowTriggers.id, triggerId))
        .returning();

    if (!updated) throw new WorkflowTriggerError('TRIGGER_NOT_FOUND', 'Trigger not found');

    // Keep the external schedule in sync for cron triggers.
    if (
        updated.triggerType === 'cron' &&
        updated.eventbridgeScheduleName &&
        (input.scheduleExpression !== undefined || input.isEnabled !== undefined)
    ) {
        try {
            await deps.scheduler.updateSchedule({
                name: updated.eventbridgeScheduleName,
                scheduleExpression: input.scheduleExpression ?? undefined,
                enabled: input.isEnabled ?? undefined,
            });
        } catch (err) {
            // Best-effort: return an error so the client can retry; the DB
            // row already reflects the desired state.
            throw new WorkflowTriggerError(
                'SCHEDULER_FAILED',
                `Failed to update schedule: ${err instanceof Error ? err.message : String(err)}`,
            );
        }
    }

    return updated;
}

export async function deleteWorkflowTrigger(
    db: TenantDb,
    triggerId: string,
    deps: CreateWorkflowTriggerDeps,
): Promise<void> {
    const existing = await getWorkflowTrigger(db, triggerId);
    if (!existing) throw new WorkflowTriggerError('TRIGGER_NOT_FOUND', 'Trigger not found');

    if (existing.eventbridgeScheduleName) {
        try {
            await deps.scheduler.deleteSchedule(existing.eventbridgeScheduleName);
        } catch (err) {
            // Delete the row anyway so the system does not leak orphan
            // rows. The scheduler will be reconciled by a periodic drift
            // job (Phase 8).
            void err;
        }
    }
    await db
        .delete(tenantSchema.workflowTriggers)
        .where(eq(tenantSchema.workflowTriggers.id, triggerId));
}

/**
 * Find triggers that match a record.* event. Used by the dispatcher.
 *
 * Match rules:
 *   - `trigger_type` == event type
 *   - `collection_id` == event collectionId
 *   - `is_enabled` == true
 *
 * `fieldFilter` is evaluated in-memory by the caller against the outbox
 * event's `values` map — this keeps SQL simple and supports operators like
 * `in` and `contains` without schema pressure.
 */
export async function findMatchingRecordTriggers(
    db: TenantDb,
    params: {
        eventType: 'record.created' | 'record.updated';
        collectionId: string;
    },
): Promise<TriggerRow[]> {
    const triggerType =
        params.eventType === 'record.created' ? 'record_created' : 'record_updated';
    return db
        .select()
        .from(tenantSchema.workflowTriggers)
        .where(
            and(
                eq(tenantSchema.workflowTriggers.triggerType, triggerType),
                eq(tenantSchema.workflowTriggers.collectionId, params.collectionId),
                eq(tenantSchema.workflowTriggers.isEnabled, true),
            ),
        );
}

/**
 * Look up a webhook trigger by path. Used by the public webhook endpoint.
 */
export async function findEnabledWebhookTrigger(
    db: TenantDb,
    webhookPath: string,
): Promise<TriggerRow | null> {
    const [row] = await db
        .select()
        .from(tenantSchema.workflowTriggers)
        .where(
            and(
                eq(tenantSchema.workflowTriggers.triggerType, 'webhook'),
                eq(tenantSchema.workflowTriggers.webhookPath, webhookPath),
                eq(tenantSchema.workflowTriggers.isEnabled, true),
                isNotNull(tenantSchema.workflowTriggers.webhookPath),
            ),
        )
        .limit(1);
    return row ?? null;
}

/**
 * Batch-load trigger rows by id. Used by the dispatcher when reacting to a
 * cron event that carries a `triggerId` in its payload.
 */
export async function getWorkflowTriggersByIds(
    db: TenantDb,
    triggerIds: string[],
): Promise<TriggerRow[]> {
    if (triggerIds.length === 0) return [];
    return db
        .select()
        .from(tenantSchema.workflowTriggers)
        .where(inArray(tenantSchema.workflowTriggers.id, triggerIds));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isUniqueViolation(err: unknown, constraint: string): boolean {
    if (!err || typeof err !== 'object') return false;
    const anyErr = err as { code?: string; message?: string };
    if (anyErr.code === '23505') return true;
    return typeof anyErr.message === 'string' && anyErr.message.includes(constraint);
}
