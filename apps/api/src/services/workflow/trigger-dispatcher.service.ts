/**
 * Trigger Dispatcher (Phase 5).
 *
 * Consumes `TriggerQueueMessage` values drained from the dedicated trigger
 * queue and fans them out into workflow execution runs. Three message kinds
 * are handled:
 *
 *   1. `record` (record.created / record.updated) — look up enabled record
 *      triggers for the collection, apply `fieldFilter` to the event's
 *      `values` map, trigger one workflow run per matching trigger.
 *   2. `cron` — carries an explicit `triggerId`; look it up, verify it's
 *      enabled, trigger one workflow run.
 *   3. `webhook` — carries `triggerId` and raw payload; trigger one run.
 *
 * Each dispatch call invokes the caller-injected `triggerWorkflow` fn (so
 * tests can inject a recorder). The top-level `dispatchTriggerMessage`
 * function is pure-ish: it takes a message + db + deps, returns a result
 * record with counts and any skipped reasons. Errors propagate up so the
 * queue consumer can decide to retry or DLQ.
 */

import type {
    TriggerQueueMessage,
    TriggerMessageEventType,
} from '@neon-monorepo/sqs';
import type { TriggerFilter } from '@neon-monorepo/workflow-contracts';
import type { TenantDb } from '../../db/tenant/client.js';
import { evaluateTriggerFilter } from './trigger-filter.js';
import {
    findMatchingRecordTriggers as defaultFindMatchingRecordTriggers,
    getWorkflowTrigger as defaultGetWorkflowTrigger,
} from './workflow-triggers.service.js';
import type { TriggerWorkflowResult } from './workflow-trigger.service.js';

export type DispatchTrigger = (opts: {
    tenantDb: TenantDb;
    tenantId: string;
    workflowId: string;
    triggerType: 'scheduled' | 'webhook' | 'manual' | 'api';
    payload: Record<string, unknown>;
}) => Promise<TriggerWorkflowResult>;

/**
 * Minimal trigger-row shape needed by the dispatcher. Matches
 * `tenantSchema.workflowTriggers.$inferSelect` but typed here to avoid a
 * direct dependency on the schema module (so tests can supply plain
 * objects without imports).
 */
export interface DispatcherTriggerRow {
    id: string;
    workflowId: string;
    triggerType: 'cron' | 'webhook' | 'record_created' | 'record_updated';
    isEnabled: boolean;
    collectionId: string | null;
    fieldFilter: unknown;
}

export interface DispatcherLookups {
    findMatchingRecordTriggers: (
        db: TenantDb,
        params: {
            eventType: 'record.created' | 'record.updated';
            collectionId: string;
        },
    ) => Promise<DispatcherTriggerRow[]>;
    getWorkflowTrigger: (db: TenantDb, triggerId: string) => Promise<DispatcherTriggerRow | null>;
}

export interface DispatcherDeps extends Partial<DispatcherLookups> {
    triggerWorkflow: DispatchTrigger;
    logger?: {
        info?: (obj: Record<string, unknown>, msg: string) => void;
        warn?: (obj: Record<string, unknown>, msg: string) => void;
        error?: (obj: Record<string, unknown>, msg: string) => void;
    };
}

function resolveLookups(deps: DispatcherDeps): DispatcherLookups {
    return {
        findMatchingRecordTriggers:
            deps.findMatchingRecordTriggers ?? defaultFindMatchingRecordTriggers,
        getWorkflowTrigger: deps.getWorkflowTrigger ?? defaultGetWorkflowTrigger,
    };
}

export interface DispatchResult {
    dispatched: number;
    skipped: Array<{ reason: string; triggerId?: string; workflowId?: string }>;
    runIds: string[];
}

/**
 * Dispatch a single trigger message.
 */
export async function dispatchTriggerMessage(
    db: TenantDb,
    message: TriggerQueueMessage,
    deps: DispatcherDeps,
): Promise<DispatchResult> {
    switch (message.kind) {
        case 'record':
            return dispatchRecordEvent(db, message, deps);
        case 'cron':
            return dispatchCronEvent(db, message, deps);
        case 'webhook':
            return dispatchWebhookEvent(db, message, deps);
        default:
            return {
                dispatched: 0,
                skipped: [{ reason: `UNKNOWN_KIND:${String((message as TriggerQueueMessage).kind)}` }],
                runIds: [],
            };
    }
}

async function dispatchRecordEvent(
    db: TenantDb,
    message: TriggerQueueMessage,
    deps: DispatcherDeps,
): Promise<DispatchResult> {
    const lookups = resolveLookups(deps);
    const eventType = message.eventType as TriggerMessageEventType;
    if (eventType !== 'record.created' && eventType !== 'record.updated') {
        return {
            dispatched: 0,
            skipped: [{ reason: `UNSUPPORTED_RECORD_EVENT:${eventType}` }],
            runIds: [],
        };
    }

    const payload = message.payload ?? {};
    const collectionId =
        typeof payload['collectionId'] === 'string' ? (payload['collectionId'] as string) : null;
    if (!collectionId) {
        return {
            dispatched: 0,
            skipped: [{ reason: 'MISSING_COLLECTION_ID' }],
            runIds: [],
        };
    }

    const triggers = await lookups.findMatchingRecordTriggers(db, {
        eventType,
        collectionId,
    });

    const values = (payload['values'] as Record<string, unknown> | undefined) ?? {};
    const runIds: string[] = [];
    const skipped: DispatchResult['skipped'] = [];

    for (const t of triggers) {
        const filter = (t.fieldFilter as TriggerFilter | null) ?? null;
        if (!evaluateTriggerFilter(filter, values)) {
            skipped.push({ reason: 'FIELD_FILTER_MISMATCH', triggerId: t.id, workflowId: t.workflowId });
            continue;
        }
        try {
            const result = await deps.triggerWorkflow({
                tenantDb: db,
                tenantId: message.tenantId,
                workflowId: t.workflowId,
                triggerType: 'scheduled', // best-fit on the existing enum; Phase 0 didn't reserve 'record_*' in workflowRunTriggerEnum
                payload: {
                    event: eventType,
                    collectionId,
                    recordId: payload['recordId'],
                    values,
                    triggerId: t.id,
                },
            });
            runIds.push(result.workflowRunId);
        } catch (err) {
            deps.logger?.error?.(
                {
                    err: err instanceof Error ? err.message : String(err),
                    triggerId: t.id,
                    workflowId: t.workflowId,
                },
                'Record trigger dispatch failed',
            );
            skipped.push({
                reason: `TRIGGER_ERROR:${err instanceof Error ? err.message : 'unknown'}`,
                triggerId: t.id,
                workflowId: t.workflowId,
            });
        }
    }

    return { dispatched: runIds.length, skipped, runIds };
}

async function dispatchCronEvent(
    db: TenantDb,
    message: TriggerQueueMessage,
    deps: DispatcherDeps,
): Promise<DispatchResult> {
    const lookups = resolveLookups(deps);
    const payload = message.payload ?? {};
    const triggerId =
        typeof payload['triggerId'] === 'string' ? (payload['triggerId'] as string) : null;
    if (!triggerId) {
        return { dispatched: 0, skipped: [{ reason: 'MISSING_TRIGGER_ID' }], runIds: [] };
    }

    const trigger = await lookups.getWorkflowTrigger(db, triggerId);
    if (!trigger) {
        return { dispatched: 0, skipped: [{ reason: 'TRIGGER_NOT_FOUND', triggerId }], runIds: [] };
    }
    if (!trigger.isEnabled || trigger.triggerType !== 'cron') {
        return {
            dispatched: 0,
            skipped: [{ reason: 'TRIGGER_DISABLED_OR_MISMATCH', triggerId }],
            runIds: [],
        };
    }

    try {
        const result = await deps.triggerWorkflow({
            tenantDb: db,
            tenantId: message.tenantId,
            workflowId: trigger.workflowId,
            triggerType: 'scheduled',
            payload: { source: 'cron', triggerId, firedAt: message.createdAt },
        });
        return { dispatched: 1, skipped: [], runIds: [result.workflowRunId] };
    } catch (err) {
        deps.logger?.error?.(
            {
                err: err instanceof Error ? err.message : String(err),
                triggerId,
                workflowId: trigger.workflowId,
            },
            'Cron trigger dispatch failed',
        );
        return {
            dispatched: 0,
            skipped: [
                {
                    reason: `TRIGGER_ERROR:${err instanceof Error ? err.message : 'unknown'}`,
                    triggerId,
                    workflowId: trigger.workflowId,
                },
            ],
            runIds: [],
        };
    }
}

async function dispatchWebhookEvent(
    db: TenantDb,
    message: TriggerQueueMessage,
    deps: DispatcherDeps,
): Promise<DispatchResult> {
    const lookups = resolveLookups(deps);
    const payload = message.payload ?? {};
    const triggerId =
        typeof payload['triggerId'] === 'string' ? (payload['triggerId'] as string) : null;
    if (!triggerId) {
        return { dispatched: 0, skipped: [{ reason: 'MISSING_TRIGGER_ID' }], runIds: [] };
    }

    const trigger = await lookups.getWorkflowTrigger(db, triggerId);
    if (!trigger) {
        return { dispatched: 0, skipped: [{ reason: 'TRIGGER_NOT_FOUND', triggerId }], runIds: [] };
    }
    if (!trigger.isEnabled || trigger.triggerType !== 'webhook') {
        return {
            dispatched: 0,
            skipped: [{ reason: 'TRIGGER_DISABLED_OR_MISMATCH', triggerId }],
            runIds: [],
        };
    }

    try {
        const result = await deps.triggerWorkflow({
            tenantDb: db,
            tenantId: message.tenantId,
            workflowId: trigger.workflowId,
            triggerType: 'webhook',
            payload: {
                source: 'webhook',
                triggerId,
                body: payload['body'],
                headers: payload['headers'],
                receivedAt: message.createdAt,
            },
        });
        return { dispatched: 1, skipped: [], runIds: [result.workflowRunId] };
    } catch (err) {
        deps.logger?.error?.(
            {
                err: err instanceof Error ? err.message : String(err),
                triggerId,
                workflowId: trigger.workflowId,
            },
            'Webhook trigger dispatch failed',
        );
        return {
            dispatched: 0,
            skipped: [
                {
                    reason: `TRIGGER_ERROR:${err instanceof Error ? err.message : 'unknown'}`,
                    triggerId,
                    workflowId: trigger.workflowId,
                },
            ],
            runIds: [],
        };
    }
}
