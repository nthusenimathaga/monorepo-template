import { Router } from 'express';
import type { Router as RouterType, Request, Response } from 'express';
import {
    createWorkflowTriggerSchema,
    updateWorkflowTriggerSchema,
} from '@neon-monorepo/workflow-contracts';
import { logger } from '../config/logger.js';
import { requirePermission } from '../middleware/permission.middleware.js';
import { parseBody } from '../validation/auth.schemas.js';
import {
    listWorkflowTriggers,
    getWorkflowTrigger,
    createWorkflowTrigger,
    updateWorkflowTrigger,
    deleteWorkflowTrigger,
    WorkflowTriggerError,
} from '../services/workflow/workflow-triggers.service.js';
import { LoggingSchedulerAdapter, type SchedulerAdapter } from '../services/scheduler/scheduler.service.js';
import type { TenantDb } from '../db/tenant/client.js';

/**
 * Phase 5 workflow-triggers admin routes. Mounted under `/api/workflow-triggers`.
 * The scheduler adapter is resolved per-request via `req.app.locals.schedulerAdapter`
 * (set by `createApp`), which lets tests swap in an {@link InMemorySchedulerAdapter}.
 */
export function createWorkflowTriggersRouter(): RouterType {
    const router = Router();

    function requireTenantDb(req: Request, res: Response): TenantDb | null {
        if (!req.tenantDb) {
            res.status(500).json({ error: 'Tenant DB not initialised' });
            return null;
        }
        return req.tenantDb;
    }

    function resolveScheduler(req: Request): SchedulerAdapter {
        const fromApp = req.app.locals.schedulerAdapter as SchedulerAdapter | undefined;
        return fromApp ?? new LoggingSchedulerAdapter(logger);
    }

    function handleTriggerError(err: unknown, res: Response): boolean {
        if (err instanceof WorkflowTriggerError) {
            const statusByCode: Record<WorkflowTriggerError['code'], number> = {
                WORKFLOW_NOT_FOUND: 404,
                COLLECTION_NOT_FOUND: 404,
                TRIGGER_NOT_FOUND: 404,
                DUPLICATE_WEBHOOK_PATH: 409,
                SCHEDULER_FAILED: 502,
            };
            res.status(statusByCode[err.code] ?? 400).json({ error: err.message, code: err.code });
            return true;
        }
        return false;
    }

    router.get('/', requirePermission('workflow_triggers:read'), async (req, res) => {
        const db = requireTenantDb(req, res);
        if (!db) return;
        const workflowId = typeof req.query.workflowId === 'string' ? req.query.workflowId : undefined;
        const triggerType = typeof req.query.triggerType === 'string' ? req.query.triggerType : undefined;
        try {
            const triggers = await listWorkflowTriggers(db, { workflowId, triggerType });
            res.json({ triggers });
        } catch (err) {
            logger.error({ err, tenantId: req.tenant?.id }, 'Failed to list workflow triggers');
            res.status(500).json({ error: 'Internal server error' });
        }
    });

    router.get('/:id', requirePermission('workflow_triggers:read'), async (req, res) => {
        const db = requireTenantDb(req, res);
        if (!db) return;
        try {
            const trigger = await getWorkflowTrigger(db, req.params.id);
            if (!trigger) return res.status(404).json({ error: 'Trigger not found' });
            res.json({ trigger });
        } catch (err) {
            logger.error({ err }, 'Failed to load workflow trigger');
            res.status(500).json({ error: 'Internal server error' });
        }
    });

    router.post('/', requirePermission('workflow_triggers:create'), async (req, res) => {
        const db = requireTenantDb(req, res);
        if (!db) return;
        const tenantId = req.tenant?.id;
        if (!tenantId) return res.status(400).json({ error: 'Tenant context required' });

        const body = parseBody(createWorkflowTriggerSchema, req, res);
        if (!body) return;

        try {
            const trigger = await createWorkflowTrigger(db, body, {
                scheduler: resolveScheduler(req),
                tenantId,
            });
            res.status(201).json({ trigger });
        } catch (err) {
            if (handleTriggerError(err, res)) return;
            logger.error({ err, tenantId }, 'Failed to create workflow trigger');
            res.status(500).json({ error: 'Internal server error' });
        }
    });

    router.patch('/:id', requirePermission('workflow_triggers:update'), async (req, res) => {
        const db = requireTenantDb(req, res);
        if (!db) return;
        const tenantId = req.tenant?.id;
        if (!tenantId) return res.status(400).json({ error: 'Tenant context required' });

        const body = parseBody(updateWorkflowTriggerSchema, req, res);
        if (!body) return;

        try {
            const trigger = await updateWorkflowTrigger(db, req.params.id, body, {
                scheduler: resolveScheduler(req),
                tenantId,
            });
            res.json({ trigger });
        } catch (err) {
            if (handleTriggerError(err, res)) return;
            logger.error({ err, tenantId, triggerId: req.params.id }, 'Failed to update workflow trigger');
            res.status(500).json({ error: 'Internal server error' });
        }
    });

    router.delete('/:id', requirePermission('workflow_triggers:delete'), async (req, res) => {
        const db = requireTenantDb(req, res);
        if (!db) return;
        const tenantId = req.tenant?.id;
        if (!tenantId) return res.status(400).json({ error: 'Tenant context required' });

        try {
            await deleteWorkflowTrigger(db, req.params.id, {
                scheduler: resolveScheduler(req),
                tenantId,
            });
            res.status(204).end();
        } catch (err) {
            if (handleTriggerError(err, res)) return;
            logger.error({ err, tenantId, triggerId: req.params.id }, 'Failed to delete workflow trigger');
            res.status(500).json({ error: 'Internal server error' });
        }
    });

    return router;
}

export const workflowTriggersRouter: RouterType = createWorkflowTriggersRouter();
