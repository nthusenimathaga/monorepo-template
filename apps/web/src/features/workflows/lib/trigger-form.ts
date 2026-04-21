import type {
    TriggerFilter,
    TriggerFilterOperator,
    TriggerFilterRule,
    WorkflowTrigger,
    WorkflowTriggerCreateInput,
    WorkflowTriggerUpdateInput,
} from '#/lib/api/types/contracts';

/**
 * Trigger types that the create endpoint accepts. Kept as a runtime array
 * so the UI can iterate for selects.
 */
export const CREATABLE_TRIGGER_TYPES = [
    'cron',
    'webhook',
    'record_created',
    'record_updated',
] as const;

export type CreatableTriggerType = (typeof CREATABLE_TRIGGER_TYPES)[number];

export const TRIGGER_TYPE_LABELS: Record<CreatableTriggerType, string> = {
    cron: 'Scheduled (cron / rate)',
    webhook: 'Webhook',
    record_created: 'When a record is created',
    record_updated: 'When a record is updated',
};

export const FILTER_OPERATORS: ReadonlyArray<{ value: TriggerFilterOperator; label: string; takesValue: boolean }> = [
    { value: 'eq', label: 'equals (=)', takesValue: true },
    { value: 'ne', label: 'not equals (!=)', takesValue: true },
    { value: 'gt', label: 'greater than (>)', takesValue: true },
    { value: 'gte', label: 'greater or equal (>=)', takesValue: true },
    { value: 'lt', label: 'less than (<)', takesValue: true },
    { value: 'lte', label: 'less or equal (<=)', takesValue: true },
    { value: 'in', label: 'in list', takesValue: true },
    { value: 'contains', label: 'contains', takesValue: true },
    { value: 'exists', label: 'has a value', takesValue: false },
];

export const SCHEDULE_EXPRESSION_REGEX = /^(rate\([^)]+\)|cron\([^)]+\)|at\([^)]+\))$/i;
export const WEBHOOK_PATH_REGEX = /^[a-z0-9][a-z0-9_-]*$/;

/**
 * Raw form state for any trigger type. String-valued fields so each
 * `<input>` can remain trivially controlled; `serializeTriggerForm`
 * coerces and validates.
 */
export interface TriggerFormState {
    triggerType: CreatableTriggerType;
    isEnabled: boolean;
    // cron
    scheduleExpression: string;
    // webhook
    webhookPath: string;
    secretKeyRef: string;
    // record_*
    collectionId: string;
    filterMatch: 'all' | 'any';
    filterRules: FilterRuleDraft[];
}

export interface FilterRuleDraft {
    field: string;
    op: TriggerFilterOperator;
    /**
     * String captured from the UI. For `in`, value is a comma-separated
     * list; for `exists`, value is ignored. We parse numbers/booleans
     * opportunistically in `serializeRule`.
     */
    valueText: string;
}

export type TriggerFormResult =
    | { ok: true; payload: WorkflowTriggerCreateInput }
    | { ok: false; error: string; field?: keyof TriggerFormState };

export function initialTriggerFormState(
    triggerType: CreatableTriggerType = 'cron',
): TriggerFormState {
    return {
        triggerType,
        isEnabled: true,
        scheduleExpression: '',
        webhookPath: '',
        secretKeyRef: '',
        collectionId: '',
        filterMatch: 'all',
        filterRules: [],
    };
}

export function newFilterRule(): FilterRuleDraft {
    return { field: '', op: 'eq', valueText: '' };
}

/**
 * Attempts to coerce `raw` into a typed filter value. Ordered so callers
 * get native types when obvious and plain strings otherwise. For `in`,
 * `raw` is split on commas and each element is coerced independently.
 */
function coerceValue(raw: string): unknown {
    const trimmed = raw.trim();
    if (trimmed === '') return '';
    if (trimmed === 'true') return true;
    if (trimmed === 'false') return false;
    if (trimmed === 'null') return null;
    // numeric
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
        const n = Number(trimmed);
        if (Number.isFinite(n)) return n;
    }
    // JSON (object / array / quoted string)
    if (/^[\[{"]/.test(trimmed)) {
        try {
            return JSON.parse(trimmed);
        } catch {
            // fall through — treat as plain string
        }
    }
    return trimmed;
}

function serializeRule(
    draft: FilterRuleDraft,
): { ok: true; rule: TriggerFilterRule } | { ok: false; error: string } {
    const field = draft.field.trim();
    if (field === '') {
        return { ok: false, error: 'Every filter rule needs a field name.' };
    }
    if (field.length > 100) {
        return { ok: false, error: 'Field names must be 100 characters or fewer.' };
    }
    if (draft.op === 'exists') {
        return { ok: true, rule: { field, op: 'exists' } };
    }
    if (draft.op === 'in') {
        const parts = draft.valueText
            .split(',')
            .map((p) => p.trim())
            .filter((p) => p.length > 0);
        if (parts.length === 0) {
            return { ok: false, error: `Filter "${field} in …" needs at least one value.` };
        }
        return { ok: true, rule: { field, op: 'in', value: parts.map(coerceValue) } };
    }
    if (draft.valueText.trim() === '') {
        return {
            ok: false,
            error: `Filter "${field}" is missing a value for operator ${draft.op}.`,
        };
    }
    return { ok: true, rule: { field, op: draft.op, value: coerceValue(draft.valueText) } };
}

function serializeFilter(
    state: TriggerFormState,
): { ok: true; filter: TriggerFilter | undefined } | { ok: false; error: string } {
    if (state.filterRules.length === 0) {
        return { ok: true, filter: undefined };
    }
    if (state.filterRules.length > 20) {
        return { ok: false, error: 'A trigger can have at most 20 filter rules.' };
    }
    const rules: TriggerFilterRule[] = [];
    for (const draft of state.filterRules) {
        const r = serializeRule(draft);
        if (!r.ok) return r;
        rules.push(r.rule);
    }
    return { ok: true, filter: { match: state.filterMatch, rules } };
}

/**
 * Validate and coerce a `TriggerFormState` into the exact payload accepted
 * by `createWorkflowTriggerSchema`. Returns `{ok: false, error}` on the
 * first validation failure so the UI can surface a single actionable
 * message.
 */
export function serializeTriggerForm(
    workflowId: string,
    state: TriggerFormState,
): TriggerFormResult {
    const base: WorkflowTriggerCreateInput = {
        workflowId,
        triggerType: state.triggerType,
        isEnabled: state.isEnabled,
    };

    if (state.triggerType === 'cron') {
        const expr = state.scheduleExpression.trim();
        if (expr === '') {
            return {
                ok: false,
                error: 'Scheduled triggers need a rate(), cron() or at() expression.',
                field: 'scheduleExpression',
            };
        }
        if (expr.length > 256) {
            return {
                ok: false,
                error: 'Schedule expression must be 256 characters or fewer.',
                field: 'scheduleExpression',
            };
        }
        if (!SCHEDULE_EXPRESSION_REGEX.test(expr)) {
            return {
                ok: false,
                error: 'Schedule expression must be rate(...), cron(...) or at(...).',
                field: 'scheduleExpression',
            };
        }
        return { ok: true, payload: { ...base, scheduleExpression: expr } };
    }

    if (state.triggerType === 'webhook') {
        const path = state.webhookPath.trim();
        if (path === '') {
            return {
                ok: false,
                error: 'Webhook triggers need a path.',
                field: 'webhookPath',
            };
        }
        if (path.length < 3 || path.length > 100) {
            return {
                ok: false,
                error: 'Webhook path must be between 3 and 100 characters.',
                field: 'webhookPath',
            };
        }
        if (!WEBHOOK_PATH_REGEX.test(path)) {
            return {
                ok: false,
                error: 'Webhook path may only contain lowercase letters, digits, "_" and "-", and must not start with "-" or "_".',
                field: 'webhookPath',
            };
        }
        const secret = state.secretKeyRef.trim();
        return {
            ok: true,
            payload: {
                ...base,
                webhookPath: path,
                ...(secret ? { secretKeyRef: secret } : {}),
            },
        };
    }

    // record_created / record_updated
    const collectionId = state.collectionId.trim();
    if (collectionId === '') {
        return {
            ok: false,
            error: 'Record triggers need a target collection.',
            field: 'collectionId',
        };
    }
    const filter = serializeFilter(state);
    if (!filter.ok) {
        return { ok: false, error: filter.error, field: 'filterRules' };
    }
    return {
        ok: true,
        payload: {
            ...base,
            collectionId,
            ...(filter.filter ? { fieldFilter: filter.filter } : {}),
        },
    };
}

/**
 * Human-readable summary rendered as a badge/description on the triggers
 * list. Kept pure so it is easy to unit test.
 */
export function describeTrigger(trigger: {
    triggerType: string;
    scheduleExpression: string | null;
    webhookPath: string | null;
    collectionId: string | null;
    fieldFilter: TriggerFilter | null;
}): string {
    switch (trigger.triggerType) {
        case 'cron':
        case 'scheduled':
            return trigger.scheduleExpression ?? 'No schedule set';
        case 'webhook':
            return trigger.webhookPath ? `/webhooks/${trigger.webhookPath}` : 'Unbound webhook';
        case 'record_created':
        case 'record_updated': {
            const ruleCount = trigger.fieldFilter?.rules.length ?? 0;
            const match = trigger.fieldFilter?.match ?? 'all';
            if (ruleCount === 0) return 'All records';
            return `${ruleCount} ${ruleCount === 1 ? 'rule' : 'rules'} (${match === 'all' ? 'AND' : 'OR'})`;
        }
        default:
            return trigger.triggerType;
    }
}

export function buildWebhookUrl(apiBaseUrl: string, webhookPath: string | null): string | null {
    if (!webhookPath) return null;
    const base = apiBaseUrl.replace(/\/$/, '');
    return `${base}/webhooks/${webhookPath}`;
}

/**
 * Convert an existing `WorkflowTrigger` back into a `TriggerFormState` so
 * the edit form can be pre-populated. Fields that are not editable
 * (webhookPath, collectionId, triggerType) are still loaded so they can be
 * displayed as read-only.
 */
export function triggerToFormState(trigger: WorkflowTrigger): TriggerFormState {
    // Map server types that share a form (e.g. 'cron' is the creatable key for
    // scheduled triggers) to a valid CreatableTriggerType.
    const type: CreatableTriggerType =
        (CREATABLE_TRIGGER_TYPES as ReadonlyArray<string>).includes(trigger.triggerType)
            ? (trigger.triggerType as CreatableTriggerType)
            : 'cron';

    const filterRules: FilterRuleDraft[] =
        trigger.fieldFilter?.rules.map((r) => ({
            field: r.field,
            op: r.op,
            valueText:
                r.value === undefined || r.value === null
                    ? ''
                    : Array.isArray(r.value)
                        ? (r.value as unknown[]).join(', ')
                        : String(r.value),
        })) ?? [];

    return {
        triggerType: type,
        isEnabled: trigger.isEnabled,
        scheduleExpression: trigger.scheduleExpression ?? '',
        webhookPath: trigger.webhookPath ?? '',
        secretKeyRef: trigger.secretKeyRef ?? '',
        collectionId: trigger.collectionId ?? '',
        filterMatch: trigger.fieldFilter?.match ?? 'all',
        filterRules,
    };
}

export type TriggerUpdateFormResult =
    | { ok: true; payload: WorkflowTriggerUpdateInput }
    | { ok: false; error: string; field?: keyof TriggerFormState };

/**
 * Validate and coerce a `TriggerFormState` into the payload accepted by
 * `updateWorkflowTriggerSchema`. Only `isEnabled`, `scheduleExpression`,
 * `fieldFilter`, and `secretKeyRef` can be changed on an existing trigger.
 */
export function serializeTriggerUpdateForm(state: TriggerFormState): TriggerUpdateFormResult {
    const base: WorkflowTriggerUpdateInput = { isEnabled: state.isEnabled };

    if (state.triggerType === 'cron') {
        const expr = state.scheduleExpression.trim();
        if (expr === '') {
            return {
                ok: false,
                error: 'Scheduled triggers need a rate(), cron() or at() expression.',
                field: 'scheduleExpression',
            };
        }
        if (!SCHEDULE_EXPRESSION_REGEX.test(expr)) {
            return {
                ok: false,
                error: 'Schedule expression must be rate(...), cron(...) or at(...).',
                field: 'scheduleExpression',
            };
        }
        return { ok: true, payload: { ...base, scheduleExpression: expr } };
    }

    if (state.triggerType === 'webhook') {
        const secret = state.secretKeyRef.trim();
        return {
            ok: true,
            payload: { ...base, secretKeyRef: secret || null },
        };
    }

    // record_created / record_updated
    const filter = serializeFilter(state);
    if (!filter.ok) {
        return { ok: false, error: filter.error, field: 'filterRules' };
    }
    return {
        ok: true,
        payload: { ...base, fieldFilter: filter.filter ?? null },
    };
}
