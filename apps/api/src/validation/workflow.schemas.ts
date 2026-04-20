import { z } from 'zod';

// Step/config/DAG schemas live in the shared contracts package. Re-exported
// here so existing route/service imports continue to work.
export {
    aiAgentConfigSchema,
    workflowStepSchema,
    dagSchema,
    triggerTypeSchema,
} from '@neon-monorepo/workflow-contracts';
import { dagSchema } from '@neon-monorepo/workflow-contracts';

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
