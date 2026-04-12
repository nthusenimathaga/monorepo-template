import { Router } from 'express';
import type { Router as RouterType } from 'express';
import { logger } from '../config/logger.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import {
    listWorkflows,
    getWorkflowById,
    createWorkflow,
    updateWorkflow,
    softDeleteWorkflow,
    listWorkflowVersions,
    createWorkflowVersion,
    publishWorkflowVersion,
    listWorkflowRuns,
    getWorkflowRun,
    getWorkflowRunSteps,
    getWorkflowRunLogs,
    cancelWorkflowRun,
} from '../services/workflow/workflow.service.js';
import { triggerWorkflow, TriggerError } from '../services/workflow/workflow-trigger.service.js';
import {
    createWorkflowSchema,
    updateWorkflowSchema,
    createWorkflowVersionSchema,
    triggerWorkflowSchema,
    listQuerySchema,
} from '../validation/workflow.schemas.js';
import { parseBody } from '../validation/auth.schemas.js';
import type { Request, Response } from 'express';
import type { TenantDb } from '../db/tenant/client.js';

const router: RouterType = Router();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function requireTenantDb(req: Request, res: Response): TenantDb | null {
    if (!req.tenantDb) {
        res.status(500).json({ error: 'Tenant DB not initialised' });
        return null;
    }
    return req.tenantDb;
}

// ---------------------------------------------------------------------------
// Workflows
// ---------------------------------------------------------------------------

// GET /workflows
router.get('/', async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    const query = listQuerySchema.safeParse(req.query);
    const { limit, offset } = query.success ? query.data : { limit: 20, offset: 0 };

    try {
        const workflows = await listWorkflows(db, { limit, offset });
        res.json({ workflows });
    } catch (err) {
        logger.error({ err }, 'Failed to list workflows');
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /workflows
router.post('/', requirePermission('workflows:create'), async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    const body = parseBody(createWorkflowSchema, req, res);
    if (!body) return;

    try {
        const workflow = await createWorkflow(db, {
            name: body.name,
            description: body.description,
            createdBy: req.user?.userId,
        });
        res.status(201).json({ workflow });
    } catch (err) {
        logger.error({ err }, 'Failed to create workflow');
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /workflows/:workflowId
router.get('/:workflowId', async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    try {
        const workflow = await getWorkflowById(db, req.params.workflowId as string);
        if (!workflow) return void res.status(404).json({ error: 'Workflow not found' });

        const versions = await listWorkflowVersions(db, workflow.id as string);
        res.json({ workflow, versions });
    } catch (err) {
        logger.error({ err }, 'Failed to get workflow');
        res.status(500).json({ error: 'Internal server error' });
    }
});

// PUT /workflows/:workflowId
router.put('/:workflowId', requirePermission('workflows:update'), async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    const body = parseBody(updateWorkflowSchema, req, res);
    if (!body) return;

    try {
        const workflow = await updateWorkflow(db, req.params.workflowId as string, body);
        if (!workflow) return void res.status(404).json({ error: 'Workflow not found' });
        res.json({ workflow });
    } catch (err) {
        logger.error({ err }, 'Failed to update workflow');
        res.status(500).json({ error: 'Internal server error' });
    }
});

// DELETE /workflows/:workflowId  (soft-delete → archived)
router.delete('/:workflowId', requirePermission('workflows:delete'), async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    try {
        const workflow = await softDeleteWorkflow(db, req.params.workflowId as string);
        if (!workflow) return void res.status(404).json({ error: 'Workflow not found' });
        res.json({ workflow });
    } catch (err) {
        logger.error({ err }, 'Failed to delete workflow');
        res.status(500).json({ error: 'Internal server error' });
    }
});

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

// POST /workflows/:workflowId/versions
router.post('/:workflowId/versions', requirePermission('workflows:create'), async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    const body = parseBody(createWorkflowVersionSchema, req, res);
    if (!body) return;

    try {
        const workflow = await getWorkflowById(db, req.params.workflowId as string);
        if (!workflow) return void res.status(404).json({ error: 'Workflow not found' });

        const version = await createWorkflowVersion(db, workflow.id, body.dag);
        res.status(201).json({ version });
    } catch (err) {
        logger.error({ err }, 'Failed to create workflow version');
        res.status(500).json({ error: 'Internal server error' });
    }
});

// PUT /workflows/versions/:versionId/publish
router.put('/versions/:versionId/publish', requirePermission('workflows:publish'), async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    try {
        const version = await publishWorkflowVersion(db, req.params.versionId as string);
        if (!version) return void res.status(404).json({ error: 'Version not found' });
        res.json({ version });
    } catch (err) {
        logger.error({ err }, 'Failed to publish workflow version');
        res.status(500).json({ error: 'Internal server error' });
    }
});

// ---------------------------------------------------------------------------
// Trigger
// ---------------------------------------------------------------------------

// POST /workflows/:workflowId/trigger
router.post('/:workflowId/trigger', requirePermission('workflows:trigger'), async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    if (!req.tenant) {
        res.status(500).json({ error: 'Tenant context missing' });
        return;
    }

    const body = parseBody(triggerWorkflowSchema, req, res);
    if (!body) return;

    try {
        const result = await triggerWorkflow({
            workflowId: req.params.workflowId as string,
            tenantId: req.tenant.id,
            tenantDb: db,
            payload: body.payload,
            versionId: body.versionId,
            triggeredBy: req.user?.userId,
            triggerType: 'manual',
        });

        res.status(202).json(result);
    } catch (err) {
        if (err instanceof TriggerError) {
            res.status(400).json({ error: err.message, code: err.code });
            return;
        }
        logger.error({ err }, 'Failed to trigger workflow');
        res.status(500).json({ error: 'Internal server error' });
    }
});

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

// GET /workflows/:workflowId/runs
router.get('/:workflowId/runs', async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    const query = listQuerySchema.safeParse(req.query);
    const { limit, offset } = query.success ? query.data : { limit: 20, offset: 0 };

    try {
        const runs = await listWorkflowRuns(db, req.params.workflowId as string, { limit, offset });
        res.json({ runs });
    } catch (err) {
        logger.error({ err }, 'Failed to list workflow runs');
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /workflows/runs/:runId
router.get('/runs/:runId', async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    try {
        const [run, steps] = await Promise.all([
            getWorkflowRun(db, req.params.runId as string),
            getWorkflowRunSteps(db, req.params.runId as string),
        ]);

        if (!run) return void res.status(404).json({ error: 'Run not found' });
        res.json({ run, steps });
    } catch (err) {
        logger.error({ err }, 'Failed to get workflow run');
        res.status(500).json({ error: 'Internal server error' });
    }
});

// GET /workflows/runs/:runId/logs
router.get('/runs/:runId/logs', async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    const query = listQuerySchema.safeParse(req.query);
    const { limit, offset } = query.success ? query.data : { limit: 100, offset: 0 };

    try {
        const logs = await getWorkflowRunLogs(db, req.params.runId as string, { limit, offset });
        res.json({ logs });
    } catch (err) {
        logger.error({ err }, 'Failed to get workflow run logs');
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /workflows/runs/:runId/cancel
router.post('/runs/:runId/cancel', requirePermission('workflows:cancel'), async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    try {
        const run = await cancelWorkflowRun(db, req.params.runId as string);
        if (!run) {
            return void res.status(404).json({ error: 'Run not found or not cancellable' });
        }
        res.json({ run });
    } catch (err) {
        logger.error({ err }, 'Failed to cancel workflow run');
        res.status(500).json({ error: 'Internal server error' });
    }
});

export { router as workflowsRouter };
