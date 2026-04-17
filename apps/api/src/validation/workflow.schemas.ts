import { z } from 'zod';

// --- Workflow Step Schema (DAG node) ---

/**
 * Active tool surface. Must stay in sync with
 * apps/worker/src/engine/tools/ai-agent-tools.ts AI_AGENT_TOOL_NAMES.
 * Stubs (send_email_sms, request_approval) were removed for production.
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

const aiAgentConfigSchema = z.object({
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

const workflowStepSchema = z.object({
    id: z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/, 'Step ID must be alphanumeric, underscores, or dashes'),
    type: z.enum(['trigger', 'delay', 'condition', 'ai_agent']),
    name: z.string().min(1).max(200),
    description: z.string().max(500).optional(),
    dependsOn: z.array(z.string()).max(50).optional(),
    config: z.record(z.string(), z.unknown()).optional().default({}),
    maxAttempts: z.number().int().min(1).max(10).optional(),
    backoffMs: z.number().int().min(100).max(300_000).optional(),
    timeoutMs: z.number().int().min(1000).max(300_000).optional(),
}).superRefine((step, ctx) => {
    if (step.type !== 'ai_agent') {
        return;
    }

    const result = aiAgentConfigSchema.safeParse(step.config ?? {});
    if (result.success) {
        return;
    }

    for (const issue of result.error.issues) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['config', ...issue.path],
            message: issue.message,
        });
    }
}).transform((step) => {
    if (step.type !== 'ai_agent') {
        return step;
    }

    const result = aiAgentConfigSchema.safeParse(step.config ?? {});
    if (!result.success) {
        return step;
    }

    return {
        ...step,
        config: result.data,
    };
});

// ---------------------------------------------------------------------------
// DAG integrity limits
// ---------------------------------------------------------------------------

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

    // Build dependency graph; validate references and self-loops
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

    // At least one root (step with no dependencies)
    const roots = dag.steps.filter((s) => !s.dependsOn || s.dependsOn.length === 0);
    if (roots.length === 0) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['steps'],
            message: 'DAG must contain at least one root step with no dependsOn',
        });
    }

    // Cycle detection via Kahn's algorithm (topological sort)
    // Edge direction: dependency -> dependent. A step is ready when all its deps are processed.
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

    // Explicit edges must correspond to declared dependsOn relationships (edge.from -> edge.to means "to depends on from")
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

// --- Workflow CRUD ---

export const createWorkflowSchema = z.object({
    name: z.string().min(1).max(255),
    description: z.string().max(1000).optional(),
});

export const updateWorkflowSchema = z.object({
    name: z.string().min(1).max(255).optional(),
    description: z.string().max(1000).optional(),
    status: z.enum(['draft', 'active', 'archived']).optional(),
});

export const createWorkflowVersionSchema = z.object({
    dag: dagSchema,
});

// --- Trigger ---

export const triggerWorkflowSchema = z.object({
    payload: z.record(z.string(), z.unknown()).optional().default({}),
    versionId: z.string().uuid('versionId must be a valid UUID').optional(),
});

// --- Pagination ---

export const listQuerySchema = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).default(0),
});
