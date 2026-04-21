/**
 * Client-side draft model for the step-form-based version builder.
 *
 * A `DagDraft` is the mutable editing state; it serialises to the canonical
 * DAG shape expected by `dagSchema` from `@neon-monorepo/workflow-contracts`.
 * Validation is delegated to `dagSchema.safeParse` so the web app and worker
 * always agree on validity.
 */

import { dagSchema } from '@neon-monorepo/workflow-contracts';
import type { StepType } from '@neon-monorepo/workflow-contracts';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type { StepType };

export interface StepDraft {
    id: string;
    type: StepType;
    name: string;
    description: string;
    dependsOn: string[];
    config: Record<string, unknown>;
    maxAttempts?: number;
    timeoutMs?: number;
}

export interface DagDraft {
    steps: StepDraft[];
}

export interface StepIssue {
    stepId: string;
    /** Dot-separated config path, e.g. `config.prompt` or `id`. */
    field: string;
    message: string;
}

// ---------------------------------------------------------------------------
// Step type metadata
// ---------------------------------------------------------------------------

export const STEP_TYPE_LABELS: Record<StepType, string> = {
    trigger: 'Trigger',
    delay: 'Delay',
    condition: 'Condition',
    ai_agent: 'AI Agent',
    send_message: 'Send Message',
    fetch_data: 'Fetch Data',
    api_call: 'API Call',
    loop_records: 'Loop Records',
    create_record: 'Create Record',
    update_record: 'Update Record',
    log_event: 'Log Event',
};

/** Step types the UI allows authors to add (excludes `trigger`). */
export const ADDABLE_STEP_TYPES: StepType[] = [
    'ai_agent',
    'send_message',
    'fetch_data',
    'api_call',
    'loop_records',
    'create_record',
    'update_record',
    'log_event',
    'condition',
    'delay',
];

// ---------------------------------------------------------------------------
// Draft construction helpers
// ---------------------------------------------------------------------------

function generateStepId(type: StepType, existingIds: ReadonlyArray<string>): string {
    const base = type.replaceAll('_', '-');
    let index = 1;
    while (existingIds.includes(`${base}-${index}`)) {
        index += 1;
    }
    return `${base}-${index}`;
}

export function emptyStepDraft(type: StepType, allStepIds: ReadonlyArray<string> = []): StepDraft {
    const id = generateStepId(type, allStepIds);
    return {
        id,
        type,
        name: STEP_TYPE_LABELS[type],
        description: '',
        dependsOn: [],
        config: {},
    };
}

export function emptyDagDraft(): DagDraft {
    return { steps: [] };
}

// ---------------------------------------------------------------------------
// Serialisation
// ---------------------------------------------------------------------------

/**
 * Converts a `DagDraft` to the raw DAG JSON object that `dagSchema` expects.
 * Omits optional fields when they are empty/undefined to produce the
 * smallest valid representation.
 */
export function serializeDraft(draft: DagDraft): unknown {
    return {
        steps: draft.steps.map((step) => ({
            id: step.id,
            type: step.type,
            name: step.name,
            ...(step.description.trim() ? { description: step.description } : {}),
            ...(step.dependsOn.length > 0 ? { dependsOn: step.dependsOn } : {}),
            config: step.config,
            ...(step.maxAttempts !== undefined ? { maxAttempts: step.maxAttempts } : {}),
            ...(step.timeoutMs !== undefined ? { timeoutMs: step.timeoutMs } : {}),
        })),
    };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export type DraftValidationResult =
    | { ok: true; dag: unknown }
    | { ok: false; stepIssues: StepIssue[]; globalError?: string };

/**
 * Serialises the draft and validates it against the authoritative `dagSchema`.
 * On failure, maps Zod issues back to `{stepId, field, message}` entries so
 * individual step forms can highlight the correct fields.
 */
export function validateAndSerialize(draft: DagDraft): DraftValidationResult {
    const dag = serializeDraft(draft);
    const result = dagSchema.safeParse(dag);
    if (result.success) return { ok: true, dag };

    const stepIssues: StepIssue[] = [];
    let globalError: string | undefined;

    for (const issue of result.error.issues) {
        if (issue.path[0] === 'steps' && typeof issue.path[1] === 'number') {
            const stepIndex = issue.path[1];
            const step = draft.steps[stepIndex];
            const field = issue.path.slice(2).map(String).join('.') || 'id';
            stepIssues.push({
                stepId: step?.id ?? String(stepIndex),
                field,
                message: issue.message,
            });
        } else {
            globalError ??= issue.message;
        }
    }

    return { ok: false, stepIssues, globalError };
}

// ---------------------------------------------------------------------------
// Import from JSON
// ---------------------------------------------------------------------------

/**
 * Parses a raw DAG JSON value (already parsed from text) into `StepDraft[]`.
 * Returns `null` when the shape is unrecognisable. Individual step configs
 * are preserved as-is so import + round-trip is lossless.
 */
export function dagToStepDrafts(dag: unknown): StepDraft[] | null {
    if (!dag || typeof dag !== 'object') return null;
    const raw = dag as Record<string, unknown>;
    if (!Array.isArray(raw.steps)) return null;
    try {
        return raw.steps.map((s: unknown) => {
            const step = s as Record<string, unknown>;
            return {
                id: String(step.id ?? ''),
                type: (step.type as StepType) ?? 'log_event',
                name: String(step.name ?? ''),
                description: String(step.description ?? ''),
                dependsOn: Array.isArray(step.dependsOn)
                    ? (step.dependsOn as string[])
                    : [],
                config: (step.config as Record<string, unknown>) ?? {},
                maxAttempts:
                    typeof step.maxAttempts === 'number' ? step.maxAttempts : undefined,
                timeoutMs:
                    typeof step.timeoutMs === 'number' ? step.timeoutMs : undefined,
            };
        });
    } catch {
        return null;
    }
}

// ---------------------------------------------------------------------------
// Issue helpers for forms
// ---------------------------------------------------------------------------

/**
 * Returns the subset of `StepIssue[]` that belong to the given step,
 * keyed by the config field path.
 */
export function issuesForStep(
    issues: StepIssue[],
    stepId: string,
): Map<string, string> {
    const map = new Map<string, string>();
    for (const issue of issues) {
        if (issue.stepId === stepId) {
            map.set(issue.field, issue.message);
        }
    }
    return map;
}
