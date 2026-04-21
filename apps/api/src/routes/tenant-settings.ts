/**
 * Tenant self-service settings (Phase 7 — WhatsApp & Tenant Settings).
 *
 * Mounted at `/api/tenants/me`, inheriting `apiLimiter → authMiddleware →
 * tenantMiddleware` from `app.ts`. `me` refers to the authenticated
 * caller's active tenant (resolved by tenantMiddleware).
 *
 * Endpoints:
 *   GET    /whatsapp-numbers         — list configured WABA numbers
 *   POST   /whatsapp-numbers         — add a number (admin/owner)
 *   DELETE /whatsapp-numbers/:id     — remove a number + invalidate cache
 *   GET    /rate-limits              — read messaging rate-limit config
 *   PUT    /rate-limits              — 501 (no override mechanism yet)
 *   GET    /integrations             — webhook base URLs (read-only)
 */

import { Router } from 'express';
import type { Router as RouterType } from 'express';
import { z } from 'zod';
import { requirePermission } from '../middleware/permission.middleware.js';
import { parseBody } from '../validation/auth.schemas.js';
import {
    listWhatsappNumbers,
    addWhatsappNumber,
    deleteWhatsappNumber,
    findWhatsappNumber,
} from '../services/tenants/whatsapp-numbers.service.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

const router: RouterType = Router();

const whatsappProviderSchema = z.enum(['cloud_api', 'infobip']);
const whatsappStatusSchema = z.enum(['pending', 'active', 'disabled', 'failed']);

const addWhatsappNumberSchema = z.object({
    provider: whatsappProviderSchema,
    phoneNumberId: z.string().trim().min(1).max(128),
    wabaId: z.string().trim().min(1).max(128).optional(),
    displayNumber: z.string().trim().min(1).max(32).optional(),
    verifiedName: z.string().trim().min(1).max(128).optional(),
    status: whatsappStatusSchema.optional(),
});

function requireTenantDb(req: import('express').Request, res: import('express').Response) {
    const db = req.tenantDb;
    const tenantId = req.tenant?.id;
    if (!db || !tenantId) {
        res.status(500).json({ error: 'Tenant context not initialised' });
        return null;
    }
    return { db, tenantId };
}

// ---------------------------------------------------------------------------
// WhatsApp numbers
// ---------------------------------------------------------------------------

router.get(
    '/whatsapp-numbers',
    requirePermission('tenant:settings:read'),
    async (req, res) => {
        const ctx = requireTenantDb(req, res);
        if (!ctx) return;
        try {
            const numbers = await listWhatsappNumbers(ctx.db);
            res.json({ numbers });
        } catch (err) {
            logger.error(
                { err, tenantId: ctx.tenantId, requestId: req.id },
                'Failed to list whatsapp numbers',
            );
            res.status(500).json({ error: 'Failed to list whatsapp numbers' });
        }
    },
);

router.post(
    '/whatsapp-numbers',
    requirePermission('tenant:settings:write'),
    async (req, res) => {
        const ctx = requireTenantDb(req, res);
        if (!ctx) return;
        const body = parseBody(addWhatsappNumberSchema, req, res);
        if (!body) return;

        try {
            const existing = await findWhatsappNumber(ctx.db, body.provider, body.phoneNumberId);
            if (existing) {
                res.status(409).json({
                    error: 'Phone number already registered for this provider',
                    code: 'WHATSAPP_NUMBER_EXISTS',
                });
                return;
            }
            const created = await addWhatsappNumber(ctx.db, body);
            logger.info(
                {
                    tenantId: ctx.tenantId,
                    provider: created.provider,
                    phoneNumberId: created.phoneNumberId,
                    requestId: req.id,
                },
                'WhatsApp number registered',
            );
            res.status(201).json({ number: created });
        } catch (err) {
            logger.error(
                { err, tenantId: ctx.tenantId, requestId: req.id },
                'Failed to add whatsapp number',
            );
            res.status(500).json({ error: 'Failed to add whatsapp number' });
        }
    },
);

router.delete(
    '/whatsapp-numbers/:id',
    requirePermission('tenant:settings:write'),
    async (req, res) => {
        const ctx = requireTenantDb(req, res);
        if (!ctx) return;
        const rawId = req.params['id'];
        const id = typeof rawId === 'string' ? rawId : '';
        if (!id) {
            res.status(400).json({ error: 'id path param is required' });
            return;
        }
        try {
            const deleted = await deleteWhatsappNumber(ctx.db, id);
            if (!deleted) {
                res.status(404).json({ error: 'WhatsApp number not found' });
                return;
            }
            logger.info(
                {
                    tenantId: ctx.tenantId,
                    provider: deleted.provider,
                    phoneNumberId: deleted.phoneNumberId,
                    requestId: req.id,
                },
                'WhatsApp number removed',
            );
            res.json({ number: deleted });
        } catch (err) {
            logger.error(
                { err, tenantId: ctx.tenantId, requestId: req.id, id },
                'Failed to delete whatsapp number',
            );
            res.status(500).json({ error: 'Failed to delete whatsapp number' });
        }
    },
);

// ---------------------------------------------------------------------------
// Messaging rate limits
// ---------------------------------------------------------------------------
//
// The worker reads rate-limit config from process env
// (`MESSAGING_RATE_LIMIT_*`) — there's no per-tenant override table yet.
// We expose the defaults here as a read-only view so operators can see
// what's in effect; PUT returns 501 until a persisted override mechanism
// is introduced in a future phase.

router.get(
    '/rate-limits',
    requirePermission('tenant:settings:read'),
    (_req, res) => {
        res.json({
            messaging: {
                scope: 'global-default',
                // The worker applies these to (tenantId, channel) windows.
                limitPerWindow: 60,
                windowMs: 60_000,
                note: 'Tenant-level overrides are not yet supported; values shown are worker defaults.',
            },
            overridable: false,
        });
    },
);

router.put(
    '/rate-limits',
    requirePermission('tenant:settings:write'),
    (_req, res) => {
        res.status(501).json({
            error: 'Rate-limit overrides are not yet supported',
            code: 'NOT_IMPLEMENTED',
        });
    },
);

// ---------------------------------------------------------------------------
// Integrations (read-only webhook URLs operators paste into providers)
// ---------------------------------------------------------------------------

router.get(
    '/integrations',
    requirePermission('tenant:settings:read'),
    (req, res) => {
        const tenantId = req.tenant?.id ?? '';
        const base = env.appUrl.replace(/\/$/, '');
        res.json({
            appUrl: base,
            whatsapp: {
                enabled: env.whatsapp.enabled,
                providers: {
                    cloudApi: {
                        enabled: env.whatsapp.enableCloudApi,
                        verifyUrl: `${base}/integrations/whatsapp/cloud-api/webhook?tenantId=${tenantId}`,
                        eventsUrl: `${base}/integrations/whatsapp/cloud-api/webhook`,
                        graphVersion: env.whatsapp.cloudApiGraphVersion,
                    },
                    infobip: {
                        enabled: env.whatsapp.enableInfobip,
                        webhookUrl: `${base}/integrations/whatsapp/infobip/webhook?tenantId=${tenantId}`,
                    },
                },
            },
        });
    },
);

export const tenantSettingsRouter: RouterType = router;
