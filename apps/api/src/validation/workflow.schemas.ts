import { z } from 'zod';

// --- Workflow Step Schema (DAG node) ---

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
