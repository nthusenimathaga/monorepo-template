/**
 * /api/ops — operational visibility endpoints.
 *
 * All routes require the `ops:read` permission. Tenant context is required
 * so run-stats / rate-limit queries are scoped to the caller's tenant.
 */

import { Router } from 'express';
import type { Router as RouterType, Request, Response } from 'express';
import { requirePermission } from '../middleware/permission.middleware.js';
import { logger } from '../config/logger.js';
import { env } from '../config/env.js';
import { getSQSClient, getQueueDepth } from '@neon-monorepo/sqs';
import { reconcileSchedules } from '../services/scheduler/scheduler-reconciler.service.js';
import { LoggingSchedulerAdapter, type SchedulerAdapter } from '../services/scheduler/scheduler.service.js';
import {
    listWorkflowTriggers,
} from '../services/workflow/workflow-triggers.service.js';
import { buildScheduleName } from '../services/scheduler/scheduler.service.js';
import {
    getRunStats,
    getWorkflowCounts,
    getRateLimitHits,
    type RunStatsWindow,
} from '../services/ops/ops.service.js';
import type { TenantDb } from '../db/tenant/client.js';

const router: RouterType = Router();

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

// ---------------------------------------------------------------------------
// GET /api/ops/queue-depth
// ---------------------------------------------------------------------------

/**
 * Returns approximate message counts for the primary workflow SQS queue and
 * its DLQ. Useful for detecting backlog spikes or dead-letter accumulation.
 *
 * Responds 500 if the primary queue is unreachable (misconfigured or
 * LocalStack down). DLQ failures are swallowed — dlq will be null.
 */
router.get('/queue-depth', requirePermission('ops:read'), async (req, res) => {
    const primaryQueueUrl = env.sqs.workflowQueueUrl;
    const dlqUrl = env.sqs.workflowDlqUrl || undefined;

    if (!primaryQueueUrl) {
        return void res.status(503).json({
            error: 'Queue depth unavailable: SQS_WORKFLOW_QUEUE_URL not configured',
        });
    }

    try {
        const client = getSQSClient(env.sqs.region);
        const snapshot = await getQueueDepth(client, {
            primaryQueueUrl,
            dlqUrl: dlqUrl || undefined,
        });
        res.json(snapshot);
    } catch (err) {
        logger.error({ err, requestId: req.id }, 'Failed to fetch queue depth');
        res.status(500).json({ error: 'Failed to fetch queue depth' });
    }
});

// ---------------------------------------------------------------------------
// GET /api/ops/scheduler-drift
// ---------------------------------------------------------------------------

/**
 * Compares the DB cron triggers for this tenant against whatever the
 * scheduler adapter reports. Returns missing / orphaned / drifted counts.
 *
 * Returns 501 when the active adapter does not support `listSchedules`
 * (e.g. `LoggingSchedulerAdapter` used in development).
 */
router.get('/scheduler-drift', requirePermission('ops:read'), async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    const tenantId = req.tenant?.id;
    if (!tenantId) {
        return void res.status(500).json({ error: 'Tenant context not initialised' });
    }

    const adapter = resolveScheduler(req);

    try {
        // Load all cron triggers for this tenant to build the expected set.
        const triggers = await listWorkflowTriggers(db, { triggerType: 'cron' });

        const expected = triggers
            .filter((t) => t.isEnabled && t.schedule)
            .map((t) => ({
                name: buildScheduleName(tenantId, t.id),
                expression: t.schedule as string,
                enabled: t.isEnabled,
                triggerId: t.id,
                tenantId,
            }));

        const report = await reconcileSchedules({ adapter, expected });
        res.json(report);
    } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes('listSchedules')) {
            return void res.status(501).json({
                error: 'Scheduler drift unavailable: adapter does not support listSchedules',
            });
        }
        logger.error({ err, requestId: req.id }, 'Failed to reconcile scheduler');
        res.status(500).json({ error: 'Failed to reconcile scheduler' });
    }
});

// ---------------------------------------------------------------------------
// GET /api/ops/run-stats?window=24h|7d|30d
// ---------------------------------------------------------------------------

/**
 * Returns aggregated workflow run counts by status for the requested time
 * window, plus the top 5 failing workflows. Also returns workflow counts by
 * status (draft/active/archived) and rate-limit hits in the last 24 h.
 */
router.get('/run-stats', requirePermission('ops:read'), async (req, res) => {
    const db = requireTenantDb(req, res);
    if (!db) return;

    const windowParam = req.query['window'];
    const window: RunStatsWindow =
        windowParam === '7d' ? '7d' : windowParam === '30d' ? '30d' : '24h';

    try {
        const [runStats, workflowCounts, rateLimitHits] = await Promise.all([
            getRunStats(db, window),
            getWorkflowCounts(db),
            getRateLimitHits(db, 24),
        ]);

        res.json({ runStats, workflowCounts, rateLimitHits });
    } catch (err) {
        logger.error({ err, requestId: req.id }, 'Failed to fetch run stats');
        res.status(500).json({ error: 'Failed to fetch run stats' });
    }
});

export { router as opsRouter };
