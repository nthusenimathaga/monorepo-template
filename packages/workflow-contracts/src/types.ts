/**
 * Shared workflow contracts.
 *
 * This package is the single source of truth for workflow step and trigger
 * enums, DAG shape, and step-execution result types across API, worker, web,
 * and mobile. Values here are locked by the Phase 0 baseline
 * (`docs/WORKFLOW_PHASE_0_BASELINE.md`).
 */

/**
 * Step types supported by the workflow execution worker today.
 *
 * Phase 6 additions: `fetch_data`, `api_call`, `loop_records`,
 * `create_record`, `update_record`, `log_event`. These operate against the
 * Phase 2 dynamic data model (`fetch_data`, `*_record`), make outbound REST
 * calls with per-tenant credentials (`api_call`), iterate over record sets
 * (`loop_records`), and append structured entries to `workflow_logs`
 * (`log_event`).
 *
 * The stale `http` value that existed only in `apps/api/src/types/workflow.ts`
 * has been removed; `api_call` replaces it.
 */
export type StepType =
    | 'trigger'
    | 'delay'
    | 'condition'
    | 'ai_agent'
    | 'send_message'
    | 'fetch_data'
    | 'api_call'
    | 'loop_records'
    | 'create_record'
    | 'update_record'
    | 'log_event';

/**
 * Ordered, readonly list of supported step types. Prefer using this tuple
 * (via `z.enum(STEP_TYPES)` or `new Set(STEP_TYPES)`) rather than
 * redeclaring the set in each consumer.
 */
export const STEP_TYPES = [
    'trigger',
    'delay',
    'condition',
    'ai_agent',
    'send_message',
    'fetch_data',
    'api_call',
    'loop_records',
    'create_record',
    'update_record',
    'log_event',
] as const satisfies readonly StepType[];

/**
 * Trigger types recorded on workflow runs and supported by the `workflow_triggers` table.
 *
 * Phase 5 additions:
 *   - `cron` (EventBridge scheduled trigger)
 *   - `record_created`, `record_updated` (record fan-out via outbox)
 */
export type TriggerType =
    | 'manual'
    | 'api'
    | 'scheduled'
    | 'webhook'
    | 'cron'
    | 'record_created'
    | 'record_updated'
    | 'whatsapp_message';

export const TRIGGER_TYPES = [
    'manual',
    'api',
    'scheduled',
    'webhook',
    'cron',
    'record_created',
    'record_updated',
    'whatsapp_message',
] as const satisfies readonly TriggerType[];

/**
 * A single step in a workflow DAG.
 */
export interface WorkflowStep {
    /** Unique step id within the workflow DAG. */
    id: string;
    type: StepType;
    name: string;
    description?: string;
    /** Step IDs this step depends on. Empty or absent means a root step. */
    dependsOn?: string[];
    /** Step-type-specific configuration. Validated per-type by the Zod schemas. */
    config: Record<string, unknown>;
    /** Retry policy (applies only to failed steps). */
    maxAttempts?: number;
    backoffMs?: number;
    timeoutMs?: number;
}

/**
 * DAG structure stored in the tenant database.
 *
 * `edges` are implicit via `dependsOn`; they may also be supplied explicitly
 * for visualization. When present, each edge MUST correspond to a declared
 * `dependsOn` relationship.
 */
export interface WorkflowDAG {
    steps: WorkflowStep[];
    edges?: Array<{ from: string; to: string }>;
}

/**
 * Workflow execution context — outputs from each executed step, keyed by
 * step id. Passed between steps by the worker.
 */
export interface WorkflowContext {
    [stepId: string]: Record<string, unknown>;
}

/**
 * Result returned by a step handler to the executor.
 */
export interface StepExecutionResult {
    success: boolean;
    output?: Record<string, unknown>;
    error?: {
        code: string;
        message: string;
        details?: Record<string, unknown>;
    };
}
