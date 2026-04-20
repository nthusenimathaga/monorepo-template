/**
 * Zod schemas for workflow DAGs and step configs.
 *
 * Moved wholesale from `apps/api/src/validation/workflow.schemas.ts` as part
 * of Phase 1 (contracts unification). Behavior is preserved byte-for-byte;
 * the API re-exports these from the package so existing route handlers
 * continue to work unchanged.
 */

import { z } from 'zod';
import { STEP_TYPES, TRIGGER_TYPES, type StepType } from './types.js';

// --- AI agent config (ai_agent step.config) ---

/**
 * Active tool surface. Must stay in sync with
 * `apps/worker/src/engine/tools/ai-agent-tools.ts` `AI_AGENT_TOOL_NAMES`.
 * Stubs (`send_email_sms`, `request_approval`) were removed for production.
 */
const activeToolSurface = [
    'get_run_context',
    'get_workflow_context',
    'list_workflows',
    'trigger_workflow',
    'schedule_followup',
    'fetch_url',
    'call_rest_api',
] as const;

const networkTools: ReadonlySet<string> = new Set(['fetch_url', 'call_rest_api']);

const aiOutputModes = ['text', 'json'] as const;

const hostnamePattern = /^(?!-)[a-z0-9-]{1,63}(\.(?!-)[a-z0-9-]{1,63})+$/i;

const aiAgentFeatureFlagsSchema = z.object({
    enableToolCalls: z.boolean().default(true),
    includeExecutionTrace: z.boolean().default(true),
}).strict();

const aiAgentMemorySchema = z.object({
    enabled: z.boolean().default(false),
    maxMessages: z.number().int().min(1).max(50).default(12),
    maxCharsPerMessage: z.number().int().min(100).max(4000).default(600),
    maxInjectedChars: z.number().int().min(500).max(20000).default(6000),
}).strict();

export const aiAgentConfigSchema = z.object({
    provider: z.enum(['openai']).default('openai'),
    model: z.string().min(1).max(100).default('gpt-4o-mini'),
    systemPrompt: z.string().min(1).max(6000).default('You are a workflow automation assistant.'),
    prompt: z.string().min(1).max(12000),
    // Default to an empty tool list. Tools must be explicitly opted-in per step.
    tools: z.array(z.enum(activeToolSurface)).max(activeToolSurface.length).default([]),
    maxIterations: z.number().int().min(1).max(12).default(6),
    maxToolCallsPerStep: z.number().int().min(1).max(25).default(10),
    stepTimeoutMs: z.number().int().min(1000).max(300_000).default(120_000),
    maxResponseBytes: z.number().int().min(1024).max(1_000_000).default(100_000),
    allowedOutboundDomains: z.array(z.string().trim().toLowerCase().regex(hostnamePattern, 'Invalid domain')).max(25).default([]),
    temperature: z.number().min(0).max(1).default(0.2),
    outputMode: z.enum(aiOutputModes).default('text'),
    featureFlags: aiAgentFeatureFlagsSchema.default({
        enableToolCalls: true,
        includeExecutionTrace: true,
    }),
    memory: aiAgentMemorySchema.default({
        enabled: false,
        maxMessages: 12,
        maxCharsPerMessage: 600,
        maxInjectedChars: 6000,
    }),
}).strict().superRefine((cfg, ctx) => {
    const uniqueToolCount = new Set(cfg.tools).size;
    if (uniqueToolCount !== cfg.tools.length) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['tools'],
            message: 'ai_agent tools must not contain duplicates',
        });
    }

    // Any network-capable tool requires an explicit, non-empty domain allowlist.
    const networkToolsUsed = cfg.tools.filter((t) => networkTools.has(t));
    if (networkToolsUsed.length > 0 && cfg.allowedOutboundDomains.length === 0) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['allowedOutboundDomains'],
            message: `Network tools (${networkToolsUsed.join(', ')}) require a non-empty allowedOutboundDomains list`,
        });
    }
});

// --- Workflow step (DAG node) ---

// --- send_message config (Phase 4) ---

/**
 * E.164 phone number validator: `+` followed by 1–15 digits.
 *
 * Templating (`{{var}}`) is allowed at authoring time because `to` may be
 * interpolated from the workflow context at execution. Bare tokens are
 * accepted here; the worker re-validates after interpolation.
 */
export const msisdnSchema = z.string().trim().min(1).max(32)
    .refine((v) => /^(\+?[1-9]\d{1,14}|\{\{[^}]+\}\})$/.test(v), {
        message: 'Recipient must be an E.164 phone number (e.g. +27821234567) or a `{{template}}` token',
    });

/**
 * `send_message` step configuration. Enforces `templateId` XOR `body` for
 * email/sms; WhatsApp uses a `messageType` discriminator (`text` | `template`
 * | `media`) and its own required fields.
 *
 * Channel enum: `email` (Phase 4), `sms` (Phase 4), `whatsapp` (Phase 7).
 */
export const sendMessageConfigSchema = z.object({
    channel: z.enum(['email', 'sms', 'whatsapp']),
    /**
     * Destination address. May contain `{{var}}` tokens resolved against the
     * workflow context at execution time.
     */
    to: z.string().min(1).max(500),
    /** Email subject. Required for `email`, ignored for `sms`/`whatsapp`. */
    subject: z.string().min(1).max(500).optional(),
    /** Inline body template. Mutually exclusive with `templateId` for email/sms/whatsapp-text. */
    body: z.string().min(1).max(10_000).optional(),
    /** Optional HTML body override (email only). */
    htmlBody: z.string().min(1).max(50_000).optional(),
    /** Tenant template id (email_templates.id or sms_templates.id). Mutually exclusive with `body`. */
    templateId: z.string().uuid().optional(),
    /** Optional template lookup by key + locale. Still requires `templateId` to be absent. */
    templateKey: z.string().min(1).max(120).optional(),
    locale: z.string().min(2).max(10).optional(),
    /** Variables for template interpolation. Keys must be simple identifiers. */
    vars: z.record(
        z.string().regex(/^[a-zA-Z0-9_.-]+$/),
        z.union([z.string(), z.number(), z.boolean(), z.null()]),
    ).optional(),
    /**
     * Optional caller-provided idempotency key. When absent the worker
     * generates one deterministically from `(workflowRunId, stepKey, attempt)`.
     */
    idempotencyKey: z.string().min(1).max(200).optional(),

    // --- WhatsApp-specific (Phase 7) ---
    /**
     * WhatsApp message kind:
     *   - `text`: free-form body (only valid inside a 24h customer-service window).
     *   - `template`: pre-approved WABA template (required for proactive sends).
     *   - `media`: image/document/video/audio.
     *
     * Required when `channel === 'whatsapp'`; ignored otherwise.
     */
    messageType: z.enum(['text', 'template', 'media']).optional(),
    /**
     * WhatsApp template reference by approved name. Mutually exclusive with
     * `templateId`/`templateKey` (those are tenant-local templates; WhatsApp
     * templates are managed in the provider portal).
     */
    templateName: z.string().min(1).max(512).optional(),
    /** Template language code (e.g. `en`, `en_US`). Required with `templateName`. */
    languageCode: z.string().min(2).max(16).optional(),
    /**
     * Positional variables injected into template body placeholders (`{{1}}`,
     * `{{2}}`, …). Keys are index strings to match Meta's schema.
     */
    variables: z.record(z.string().regex(/^[1-9][0-9]?$/), z.string().max(4096)).optional(),
    /** Media type for `messageType === 'media'`. */
    mediaType: z.enum(['image', 'document', 'video', 'audio']).optional(),
    /** Publicly reachable media URL (adapter downloads or forwards). */
    mediaUrl: z.string().url().max(2048).optional(),
    /** Caption for image/video/document. */
    caption: z.string().max(4096).optional(),
    /** Filename for document uploads. */
    filename: z.string().max(256).optional(),
}).strict().superRefine((cfg, ctx) => {
    if (cfg.channel === 'whatsapp') {
        if (!cfg.messageType) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['messageType'],
                message: 'whatsapp sends require `messageType` (text | template | media)',
            });
            return;
        }
        if (cfg.messageType === 'text') {
            if (!cfg.body) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['body'],
                    message: 'whatsapp text sends require `body`',
                });
            }
            if (cfg.templateName || cfg.templateId || cfg.templateKey) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['templateName'],
                    message: 'whatsapp text sends must not reference a template',
                });
            }
        } else if (cfg.messageType === 'template') {
            if (!cfg.templateName) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['templateName'],
                    message: 'whatsapp template sends require `templateName`',
                });
            }
            if (!cfg.languageCode) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['languageCode'],
                    message: 'whatsapp template sends require `languageCode`',
                });
            }
            if (cfg.body) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['body'],
                    message: 'whatsapp template sends cannot include inline `body`',
                });
            }
        } else if (cfg.messageType === 'media') {
            if (!cfg.mediaType) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['mediaType'],
                    message: 'whatsapp media sends require `mediaType`',
                });
            }
            if (!cfg.mediaUrl) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['mediaUrl'],
                    message: 'whatsapp media sends require `mediaUrl`',
                });
            }
        }
        return;
    }

    // email / sms path: templateId XOR templateKey XOR body
    const hasTemplate = Boolean(cfg.templateId || cfg.templateKey);
    const hasBody = Boolean(cfg.body);

    if (hasTemplate && hasBody) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['body'],
            message: 'send_message cannot specify both a template (templateId/templateKey) and inline body',
        });
    }
    if (!hasTemplate && !hasBody) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['body'],
            message: 'send_message requires either `templateId`/`templateKey` or inline `body`',
        });
    }

    if (cfg.channel === 'email' && !hasTemplate && !cfg.subject) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['subject'],
            message: 'Email sends require a subject (provide inline or via template)',
        });
    }

    if (cfg.templateKey && cfg.templateId) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['templateKey'],
            message: 'Provide either templateId or templateKey, not both',
        });
    }

    // whatsapp-only fields must not appear on email/sms
    const waOnlyFields = ['messageType', 'templateName', 'languageCode', 'variables', 'mediaType', 'mediaUrl', 'caption', 'filename'] as const;
    for (const field of waOnlyFields) {
        if (cfg[field] !== undefined) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: [field],
                message: `\`${field}\` is only valid on whatsapp sends`,
            });
        }
    }
});

// --- Phase 6 step configs ---

/**
 * Shared operator enum for step-level condition predicates and `fetch_data`
 * filters. Superset of the Phase 5 trigger-filter operators; adds `neq`
 * (backwards-compatible alias for `ne`), `notContains`, `startsWith`, and
 * `endsWith` so step authors can express common string/collection checks
 * without a regex.
 */
export const stepConditionOperatorSchema = z.enum([
    'eq',
    'neq',
    'ne',
    'gt',
    'gte',
    'lt',
    'lte',
    'in',
    'contains',
    'notContains',
    'startsWith',
    'endsWith',
    'exists',
]);

export type StepConditionOperator = z.infer<typeof stepConditionOperatorSchema>;

const fetchDataFilterRuleSchema = z.object({
    field: z.string().min(1).max(120),
    op: stepConditionOperatorSchema,
    value: z.unknown().optional(),
}).strict();

/**
 * `fetch_data` step: pulls records from the dynamic data model (Phase 2)
 * and stores them on the step output under `records` / `count`. Filter
 * rules are evaluated in-memory by the worker so the config schema stays
 * SQL-agnostic.
 */
export const fetchDataConfigSchema = z.object({
    /** Collection name or UUID. */
    collection: z.string().trim().min(1).max(255),
    filter: z.object({
        match: z.enum(['all', 'any']).default('all'),
        rules: z.array(fetchDataFilterRuleSchema).min(1).max(20),
    }).strict().optional(),
    limit: z.number().int().min(1).max(1000).default(100),
    offset: z.number().int().min(0).max(100_000).default(0),
    orderBy: z.object({
        field: z.string().min(1).max(120).default('createdAt'),
        direction: z.enum(['asc', 'desc']).default('desc'),
    }).strict().optional(),
}).strict();

const httpMethodSchema = z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

const urlSchema = z.string().trim().min(1).max(2048).url('Invalid URL');

/**
 * `api_call` step: outbound REST request. Credentials are resolved from
 * tenant secrets by key reference (`secretHeaderName` + `secretKeyRef`) so
 * secret material never lives in the DAG JSON.
 */
export const apiCallConfigSchema = z.object({
    url: urlSchema,
    method: httpMethodSchema.default('GET'),
    headers: z.record(z.string().regex(/^[A-Za-z0-9_-]+$/), z.string().max(2000)).optional(),
    query: z.record(z.string().min(1).max(120), z.union([z.string(), z.number(), z.boolean()])).optional(),
    body: z.union([z.record(z.string(), z.unknown()), z.string().max(64_000)]).optional(),
    /** Target header name for an injected tenant secret (e.g. `Authorization`). */
    secretHeaderName: z.string().regex(/^[A-Za-z0-9_-]+$/).max(120).optional(),
    /** Tenant secret key to resolve and inject as the header value. */
    secretKeyRef: z.string().trim().min(1).max(200).optional(),
    /** Optional prefix for the secret header value (e.g. `Bearer `). */
    secretHeaderPrefix: z.string().max(40).optional(),
    timeoutMs: z.number().int().min(1000).max(120_000).default(30_000),
    maxRetries: z.number().int().min(0).max(5).default(2),
    maxResponseBytes: z.number().int().min(1024).max(2_000_000).default(200_000),
    allowedDomains: z.array(z.string().trim().toLowerCase().regex(hostnamePattern, 'Invalid domain')).max(25).optional(),
    expectJson: z.boolean().default(true),
}).strict().superRefine((cfg, ctx) => {
    if (cfg.secretHeaderName && !cfg.secretKeyRef) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['secretKeyRef'],
            message: 'secretHeaderName requires secretKeyRef',
        });
    }
    if (cfg.secretKeyRef && !cfg.secretHeaderName) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['secretHeaderName'],
            message: 'secretKeyRef requires secretHeaderName',
        });
    }
});

/**
 * `loop_records` step: resolves an iterable list of records — either from a
 * collection filter or from a JSON path into the workflow context — and
 * emits `records[]` + `count`. Loop-body fan-out is DAG-level (handled by
 * the step executor) and capped by `maxIterations`.
 */
export const loopRecordsConfigSchema = z.object({
    /** Collection name or UUID. Mutually exclusive with `itemsPath`. */
    collection: z.string().trim().min(1).max(255).optional(),
    filter: z.object({
        match: z.enum(['all', 'any']).default('all'),
        rules: z.array(fetchDataFilterRuleSchema).min(1).max(20),
    }).strict().optional(),
    /** JSON path into the workflow context — e.g. `fetch_customers.records`. */
    itemsPath: z.string().min(1).max(200).optional(),
    maxIterations: z.number().int().min(1).max(1000).default(100),
    orderBy: z.object({
        field: z.string().min(1).max(120).default('createdAt'),
        direction: z.enum(['asc', 'desc']).default('desc'),
    }).strict().optional(),
}).strict().superRefine((cfg, ctx) => {
    const sources = [cfg.collection ? 'collection' : null, cfg.itemsPath ? 'itemsPath' : null].filter(Boolean);
    if (sources.length === 0) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['collection'],
            message: 'loop_records requires either `collection` or `itemsPath`',
        });
    }
    if (sources.length > 1) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['itemsPath'],
            message: 'loop_records cannot specify both `collection` and `itemsPath`',
        });
    }
});

/**
 * `create_record` step: writes a new record into a tenant collection.
 * `values` keys are field names; values may contain `{{var}}` tokens that
 * are interpolated against the workflow context before type coercion.
 */
export const createRecordConfigSchema = z.object({
    collection: z.string().trim().min(1).max(255),
    values: z.record(
        z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/, 'Invalid field name'),
        z.unknown(),
    ),
}).strict();

/**
 * `update_record` step: partial update of an existing record. Supports
 * templated `recordId` so records created earlier in the run can be
 * mutated by id.
 */
export const updateRecordConfigSchema = z.object({
    collection: z.string().trim().min(1).max(255),
    recordId: z.string().min(1).max(200),
    values: z.record(
        z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/, 'Invalid field name'),
        z.unknown(),
    ),
}).strict();

/**
 * `log_event` step: appends a structured log entry to `workflow_logs` for
 * the current run. Intentionally side-effect-free beyond the write — this
 * is the workflow author's audit primitive.
 */
export const logEventConfigSchema = z.object({
    level: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    message: z.string().min(1).max(2000),
    data: z.record(z.string(), z.unknown()).optional(),
}).strict();

// --- Workflow step (DAG node) ---

export const workflowStepSchema = z.object({
    id: z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/, 'Step ID must be alphanumeric, underscores, or dashes'),
    type: z.enum(STEP_TYPES),
    name: z.string().min(1).max(200),
    description: z.string().max(500).optional(),
    dependsOn: z.array(z.string()).max(50).optional(),
    config: z.record(z.string(), z.unknown()).optional().default({}),
    maxAttempts: z.number().int().min(1).max(10).optional(),
    backoffMs: z.number().int().min(100).max(300_000).optional(),
    timeoutMs: z.number().int().min(1000).max(300_000).optional(),
}).superRefine((step, ctx) => {
    const schema = STEP_CONFIG_SCHEMAS[step.type];
    if (!schema) return;

    const result = schema.safeParse(step.config ?? {});
    if (!result.success) {
        for (const issue of result.error.issues) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['config', ...issue.path],
                message: issue.message,
            });
        }
    }
}).transform((step) => {
    const schema = STEP_CONFIG_SCHEMAS[step.type];
    if (!schema) return step;

    const result = schema.safeParse(step.config ?? {});
    if (!result.success) return step;
    return { ...step, config: result.data as Record<string, unknown> };
});

/**
 * Per-step-type config schema registry. Mutually referenced by the
 * `workflowStepSchema` superRefine + transform; kept here so adding a new
 * step type only requires one new schema + one registry entry.
 */
const STEP_CONFIG_SCHEMAS: Partial<Record<StepType, z.ZodTypeAny>> = {
    ai_agent: aiAgentConfigSchema,
    send_message: sendMessageConfigSchema,
    fetch_data: fetchDataConfigSchema,
    api_call: apiCallConfigSchema,
    loop_records: loopRecordsConfigSchema,
    create_record: createRecordConfigSchema,
    update_record: updateRecordConfigSchema,
    log_event: logEventConfigSchema,
};

// --- DAG integrity ---

const DAG_MAX_STEPS = 200;

/**
 * DAG integrity rules:
 *  - unique step ids
 *  - every dependsOn id exists
 *  - no self-loops
 *  - no cycles (Kahn's algorithm)
 *  - at least one root (step with no dependsOn)
 *  - every explicit edge matches a dependsOn relationship
 *  - bounded size
 */
function validateDagIntegrity(
    dag: { steps: Array<{ id: string; dependsOn?: string[] }>; edges?: Array<{ from: string; to: string }> },
    ctx: z.RefinementCtx,
): void {
    if (dag.steps.length > DAG_MAX_STEPS) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['steps'],
            message: `A workflow cannot have more than ${DAG_MAX_STEPS} steps`,
        });
        return;
    }

    const idIndex = new Map<string, number>();
    dag.steps.forEach((step, index) => {
        if (idIndex.has(step.id)) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['steps', index, 'id'],
                message: `Duplicate step id: ${step.id}`,
            });
        } else {
            idIndex.set(step.id, index);
        }
    });

    const adjacency = new Map<string, Set<string>>();
    dag.steps.forEach((step, index) => {
        adjacency.set(step.id, new Set());
        const deps = step.dependsOn ?? [];
        deps.forEach((dep, depIndex) => {
            if (dep === step.id) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['steps', index, 'dependsOn', depIndex],
                    message: `Step ${step.id} cannot depend on itself`,
                });
                return;
            }
            if (!idIndex.has(dep)) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['steps', index, 'dependsOn', depIndex],
                    message: `dependsOn references unknown step: ${dep}`,
                });
                return;
            }
            adjacency.get(step.id)!.add(dep);
        });
    });

    const roots = dag.steps.filter((s) => !s.dependsOn || s.dependsOn.length === 0);
    if (roots.length === 0) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['steps'],
            message: 'DAG must contain at least one root step with no dependsOn',
        });
    }

    // Cycle detection via Kahn's algorithm (topological sort)
    const inDegree = new Map<string, number>();
    const dependents = new Map<string, Set<string>>();
    for (const step of dag.steps) {
        inDegree.set(step.id, (step.dependsOn ?? []).length);
        dependents.set(step.id, new Set());
    }
    for (const step of dag.steps) {
        for (const dep of step.dependsOn ?? []) {
            if (dependents.has(dep)) {
                dependents.get(dep)!.add(step.id);
            }
        }
    }

    const queue: string[] = [];
    for (const [stepId, deg] of inDegree.entries()) {
        if (deg === 0) queue.push(stepId);
    }

    let processed = 0;
    while (queue.length > 0) {
        const current = queue.shift()!;
        processed += 1;
        for (const dependent of dependents.get(current) ?? []) {
            const next = (inDegree.get(dependent) ?? 0) - 1;
            inDegree.set(dependent, next);
            if (next === 0) queue.push(dependent);
        }
    }

    if (processed !== dag.steps.length) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['steps'],
            message: 'DAG contains a cycle; steps must form a directed acyclic graph',
        });
    }

    if (dag.edges) {
        dag.edges.forEach((edge, edgeIndex) => {
            if (!idIndex.has(edge.from)) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['edges', edgeIndex, 'from'],
                    message: `edge.from references unknown step: ${edge.from}`,
                });
                return;
            }
            if (!idIndex.has(edge.to)) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['edges', edgeIndex, 'to'],
                    message: `edge.to references unknown step: ${edge.to}`,
                });
                return;
            }
            if (!(adjacency.get(edge.to)?.has(edge.from))) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['edges', edgeIndex],
                    message: `edge ${edge.from} -> ${edge.to} has no matching dependsOn on step ${edge.to}`,
                });
            }
        });
    }
}

export const dagSchema = z.object({
    steps: z.array(workflowStepSchema).min(1, 'A workflow must have at least one step'),
    edges: z
        .array(z.object({ from: z.string(), to: z.string() }))
        .optional(),
}).superRefine((dag, ctx) => {
    validateDagIntegrity(dag as { steps: Array<{ id: string; dependsOn?: string[] }>; edges?: Array<{ from: string; to: string }> }, ctx);
});

// --- Trigger type ---

export const triggerTypeSchema = z.enum(TRIGGER_TYPES);

// --- Workflow Triggers (Phase 5) ---

/**
 * Operators supported for `record_created` / `record_updated` filter rules.
 * The trigger dispatcher evaluates these in-memory against the outbox event
 * payload's `values` map; no SQL is generated from filter rules.
 */
export const triggerFilterOperatorSchema = z.enum([
    'eq',
    'ne',
    'in',
    'gt',
    'gte',
    'lt',
    'lte',
    'contains',
    'exists',
]);

export const triggerFilterRuleSchema = z.object({
    field: z.string().min(1).max(100),
    op: triggerFilterOperatorSchema,
    value: z.unknown().optional(),
}).strict();

export const triggerFilterSchema = z.object({
    /** 'all' = AND, 'any' = OR. Defaults to AND for safety. */
    match: z.enum(['all', 'any']).default('all'),
    rules: z.array(triggerFilterRuleSchema).min(1).max(20),
}).strict();

/**
 * Cron expression accepted by AWS EventBridge Scheduler. Supports both
 * `rate(...)` and `cron(...)` forms. Lightly validated here; AWS is the
 * authority on exact syntax.
 */
const scheduleExpressionSchema = z
    .string()
    .trim()
    .regex(
        /^(rate\([^)]+\)|cron\([^)]+\)|at\([^)]+\))$/i,
        'scheduleExpression must be a rate(), cron() or at() expression',
    )
    .max(256);

const webhookPathSchema = z
    .string()
    .trim()
    .min(3)
    .max(100)
    .regex(/^[a-z0-9][a-z0-9_-]*$/, 'webhookPath may only contain lowercase alphanumerics, _ and -');

/**
 * CRUD schema for `POST /api/workflow-triggers`.
 *
 * Each `triggerType` has its own required fields — enforced via superRefine
 * so clients get clear error messages.
 */
export const createWorkflowTriggerSchema = z.object({
    workflowId: z.string().uuid(),
    triggerType: z.enum(['cron', 'webhook', 'record_created', 'record_updated']),
    isEnabled: z.boolean().default(true),
    scheduleExpression: scheduleExpressionSchema.optional(),
    collectionId: z.string().uuid().optional(),
    fieldFilter: triggerFilterSchema.optional(),
    webhookPath: webhookPathSchema.optional(),
    /** Name of the tenant secret whose value is the HMAC signing key. */
    secretKeyRef: z.string().trim().min(1).max(200).optional(),
}).strict().superRefine((v, ctx) => {
    if (v.triggerType === 'cron') {
        if (!v.scheduleExpression) {
            ctx.addIssue({
                code: 'custom',
                path: ['scheduleExpression'],
                message: 'cron triggers require scheduleExpression',
            });
        }
    }
    if (v.triggerType === 'webhook') {
        if (!v.webhookPath) {
            ctx.addIssue({
                code: 'custom',
                path: ['webhookPath'],
                message: 'webhook triggers require webhookPath',
            });
        }
    }
    if (v.triggerType === 'record_created' || v.triggerType === 'record_updated') {
        if (!v.collectionId) {
            ctx.addIssue({
                code: 'custom',
                path: ['collectionId'],
                message: 'record triggers require collectionId',
            });
        }
    }
});

export const updateWorkflowTriggerSchema = z.object({
    isEnabled: z.boolean().optional(),
    scheduleExpression: scheduleExpressionSchema.optional(),
    fieldFilter: triggerFilterSchema.nullable().optional(),
    secretKeyRef: z.string().trim().min(1).max(200).nullable().optional(),
}).strict();

export type WorkflowTriggerCreateInput = z.infer<typeof createWorkflowTriggerSchema>;
export type WorkflowTriggerUpdateInput = z.infer<typeof updateWorkflowTriggerSchema>;
export type TriggerFilter = z.infer<typeof triggerFilterSchema>;
export type TriggerFilterRule = z.infer<typeof triggerFilterRuleSchema>;
