import { z } from 'zod';

// --- Workflow Step Schema (DAG node) ---

const phase0ToolSurface = [
    'fetch_url',
    'get_run_context',
    'list_workflows',
    'trigger_workflow',
    'send_email_sms',
    'get_workflow_context',
    'schedule_followup',
    'request_approval',
    'call_rest_api',
] as const;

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
    tools: z.array(z.enum(phase0ToolSurface)).max(phase0ToolSurface.length).default([...phase0ToolSurface]),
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
});

const workflowStepSchema = z.object({
    id: z.string().min(1).max(100).regex(/^[a-zA-Z0-9_-]+$/, 'Step ID must be alphanumeric, underscores, or dashes'),
    type: z.enum(['trigger', 'http', 'delay', 'condition', 'ai_agent']),
    name: z.string().min(1).max(200),
    description: z.string().max(500).optional(),
    dependsOn: z.array(z.string()).optional(),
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

export const dagSchema = z.object({
    steps: z.array(workflowStepSchema).min(1, 'A workflow must have at least one step'),
    edges: z
        .array(z.object({ from: z.string(), to: z.string() }))
        .optional(),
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
