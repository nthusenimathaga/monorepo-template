/**
 * Message sent to SQS for workflow step execution
 */
export interface WorkflowStepMessage {
    tenantId: string;
    workflowRunId: string;
    stepKey: string;
    stepType: string;
    attempt: number;
    context: Record<string, unknown>;
    delaySeconds?: number;
}

/**
 * SQS message attributes and body wrapper
 */
export interface SQSWorkflowMessage {
    body: string; // JSON stringified WorkflowStepMessage
    messageAttributes?: {
        tenantId: { DataType: 'String'; StringValue: string };
        workflowRunId: { DataType: 'String'; StringValue: string };
    };
}

/**
 * Discriminator for trigger-queue messages. Matches the `kind` attribute on
 * SQS messages for cheap pre-parse routing.
 */
export type TriggerMessageKind = 'record' | 'webhook' | 'cron';

/**
 * Canonical outbox event types surfaced onto the trigger queue.
 * `record.deleted` is included so downstream consumers can choose to ignore it
 * safely; it is not wired to workflow triggers in Phase 3.
 */
export type TriggerMessageEventType =
    | 'record.created'
    | 'record.updated'
    | 'record.deleted'
    | 'workflow.trigger';

/**
 * Message published by the outbox publisher onto the dedicated trigger queue.
 * The trigger dispatcher (Phase 5) consumes these and fans out to matching
 * workflow_triggers rows, then enqueues workflow execution jobs.
 *
 * Payload shape is intentionally permissive; each kind documents its contract
 * in docs/WORKFLOW_EXTENSION_PLAN.md.
 */
export interface TriggerQueueMessage {
    tenantId: string;
    outboxEventId: string;
    kind: TriggerMessageKind;
    eventType: TriggerMessageEventType;
    aggregateType: string;
    aggregateId: string;
    payload: Record<string, unknown>;
    createdAt: string; // ISO timestamp from outbox_events.created_at
}
