/**
 * Zod schemas for workflow DAGs and step configs.
 *
 * Moved wholesale from `apps/api/src/validation/workflow.schemas.ts` as part
 * of Phase 1 (contracts unification). Behavior is preserved byte-for-byte;
 * the API re-exports these from the package so existing route handlers
 * continue to work unchanged.
 */

import { z } from 'zod';
import { STEP_TYPES, TRIGGER_TYPES } from './types.js';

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
 * `send_message` step configuration. Enforces `templateId` XOR `body` at the
 * validator layer so invalid workflow definitions are rejected at API
 * authoring time, not at execution time.
 *
 * Channel enum intentionally only includes `email` and `sms` for Phase 4.
 * `whatsapp` is added in Phase 7.
 */
export const sendMessageConfigSchema = z.object({
    channel: z.enum(['email', 'sms']),
    /**
     * Destination address. May contain `{{var}}` tokens resolved against the
     * workflow context at execution time.
     */
    to: z.string().min(1).max(500),
    /** Email subject. Required for `email`, ignored for `sms`. */
    subject: z.string().min(1).max(500).optional(),
    /** Inline body template. Mutually exclusive with `templateId`. */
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
}).strict().superRefine((cfg, ctx) => {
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
});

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
    if (step.type === 'ai_agent') {
        const result = aiAgentConfigSchema.safeParse(step.config ?? {});
        if (!result.success) {
            for (const issue of result.error.issues) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['config', ...issue.path],
                    message: issue.message,
                });
            }
        }
        return;
    }

    if (step.type === 'send_message') {
        const result = sendMessageConfigSchema.safeParse(step.config ?? {});
        if (!result.success) {
            for (const issue of result.error.issues) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['config', ...issue.path],
                    message: issue.message,
                });
            }
        }
    }
}).transform((step) => {
    if (step.type === 'ai_agent') {
        const result = aiAgentConfigSchema.safeParse(step.config ?? {});
        if (!result.success) return step;
        return { ...step, config: result.data };
    }

    if (step.type === 'send_message') {
        const result = sendMessageConfigSchema.safeParse(step.config ?? {});
        if (!result.success) return step;
        return { ...step, config: result.data };
    }

    return step;
});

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
