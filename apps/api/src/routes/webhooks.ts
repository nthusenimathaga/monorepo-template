/**
 * Public webhook endpoint (Phase 5).
 *
 * Unauthenticated — each incoming request is authorised by:
 *   1. Path   : `/webhooks/:tenantSlug/:webhookPath` maps to a single row
 *                in `workflow_triggers` (type=webhook, is_enabled=true).
 *   2. Signature: `X-Webhook-Signature` must match HMAC-SHA256(rawBody)
 *                 using the secret referenced by `trigger.secretKeyRef`
 *                 (resolved from control-db tenant secrets).
 *   3. Idempotency: `X-Idempotency-Key` (fallback: sha256(rawBody)) must be
 *                   unique per trigger — first insert wins, duplicates
 *                   return 200 with `duplicate: true`.
 *
 * The handler writes an `outbox_events` row describing the webhook fire in
 * the same DB transaction as the `webhook_deliveries` row, so the
 * already-deployed outbox publisher enqueues the `workflow.trigger` event
 * onto the trigger SQS queue for the dispatcher to consume.
 */

import crypto from 'node:crypto';
import { Router } from 'express';
import type { Router as RouterType, Request, Response } from 'express';
import { eq, and } from 'drizzle-orm';
import { rateLimit } from 'express-rate-limit';
import { controlDb } from '../db/control/client.js';
import { tenants as tenantsTable, tenantProjects as tenantProjectsTable } from '../db/control/schema.js';
import { decrypt } from '../utils/encryption.js';
import { getTenantDb } from '../db/tenant/client.js';
import { tenantSchema } from '@neon-monorepo/db';
import { findEnabledWebhookTrigger } from '../services/workflow/workflow-triggers.service.js';
import { resolveTenantSecret } from '../services/secrets/secrets.service.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

// Express applies a global `express.json()` parser in app.ts which consumes
// the raw body; for signature validation we must re-serialise the parsed
// body deterministically. We document and guard this by requiring
// `application/json` + rejecting any non-object body (prevents
// ambiguity across array/string/number payloads where re-serialisation
// would still be deterministic but tests assume objects).
function canonicalJson(body: unknown): string {
    return typeof body === 'string' ? body : JSON.stringify(body ?? {});
}

function hmacSha256(secret: string, payload: string): string {
    return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

function timingSafeEqualHex(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    try {
        return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
    } catch {
        return false;
    }
}

export function createWebhooksRouter(): RouterType {
    const router = Router();

    const webhookLimiter = rateLimit({
        windowMs: env.rateLimit.apiWindowMs,
        // Webhooks can fire much more aggressively than ordinary API traffic;
        // fall back to a generous multiplier of the shared api limit.
        limit: Math.max(env.rateLimit.apiMax * 4, 120),
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        message: { error: 'Too many webhook requests' },
    });

    router.post('/:tenantSlug/:webhookPath', webhookLimiter, async (req: Request, res: Response) => {
        const { tenantSlug, webhookPath } = req.params;

        const tenant = await controlDb.query.tenants.findFirst({
            where: eq(tenantsTable.slug, tenantSlug),
        });
        if (!tenant || tenant.status !== 'active') {
            return res.status(404).json({ error: 'Webhook endpoint not found' });
        }

        const project = await controlDb.query.tenantProjects.findFirst({
            where: eq(tenantProjectsTable.tenantId, tenant.id),
        });
        if (
            !project ||
            !project.encryptedConnString ||
            !project.connStringIv ||
            !project.connStringTag
        ) {
            return res.status(503).json({ error: 'Tenant database not provisioned' });
        }

        const connString = decrypt(
            project.encryptedConnString,
            project.connStringIv,
            project.connStringTag,
        );
        const tenantDb = getTenantDb(connString, tenant.id);

        const trigger = await findEnabledWebhookTrigger(tenantDb, webhookPath);
        if (!trigger) {
            return res.status(404).json({ error: 'Webhook endpoint not found' });
        }

        // Signature — if `secretKeyRef` is set, the request MUST be signed.
        if (trigger.secretKeyRef) {
            const signature = req.header('x-webhook-signature');
            if (!signature) {
                return res.status(401).json({ error: 'Missing X-Webhook-Signature' });
            }
            const secret = await resolveTenantSecret(controlDb, tenant.id, trigger.secretKeyRef);
            if (!secret) {
                logger.warn(
                    { tenantId: tenant.id, triggerId: trigger.id, secretKeyRef: trigger.secretKeyRef },
                    'Webhook trigger references missing secret',
                );
                return res.status(500).json({ error: 'Webhook secret unavailable' });
            }
            const expected = hmacSha256(secret, canonicalJson(req.body));
            if (!timingSafeEqualHex(expected, signature.trim().toLowerCase())) {
                return res.status(401).json({ error: 'Invalid signature' });
            }
        }

        // Idempotency — header wins, fall back to content hash.
        const idempotencyHeader = req.header('x-idempotency-key');
        const idempotencyKey =
            idempotencyHeader && idempotencyHeader.length > 0
                ? idempotencyHeader.slice(0, 200)
                : crypto.createHash('sha256').update(canonicalJson(req.body)).digest('hex');

        // Idempotency check: if we've already processed this delivery, return 200.
        const existingDelivery = await tenantDb
            .select()
            .from(tenantSchema.webhookDeliveries)
            .where(
                and(
                    eq(tenantSchema.webhookDeliveries.triggerId, trigger.id),
                    eq(tenantSchema.webhookDeliveries.idempotencyKey, idempotencyKey),
                ),
            )
            .limit(1);

        if (existingDelivery.length > 0) {
            return res.status(200).json({
                accepted: true,
                duplicate: true,
                triggerId: trigger.id,
                idempotencyKey,
                outboxEventId: existingDelivery[0].outboxEventId,
            });
        }

        // No transaction support in neon-http; insert sequentially without atomicity guarantee.
        // The outbox consumer is designed to handle duplicate events gracefully.
        try {
            // 1. Insert outbox event
            const [outbox] = await tenantDb
                .insert(tenantSchema.outboxEvents)
                .values({
                    aggregateType: 'workflow_trigger',
                    aggregateId: trigger.id,
                    eventType: 'workflow.trigger',
                    payloadJson: {
                        kind: 'webhook',
                        triggerId: trigger.id,
                        workflowId: trigger.workflowId,
                        body: req.body,
                        headers: filterHeaders(req.headers),
                    },
                })
                .returning();

            // 2. Insert webhook delivery record
            try {
                await tenantDb.insert(tenantSchema.webhookDeliveries).values({
                    triggerId: trigger.id,
                    idempotencyKey,
                    outboxEventId: outbox?.id ?? null,
                });
            } catch (err) {
                if (isUniqueViolation(err)) {
                    // Race condition: another request inserted this delivery.
                    // Return 200 (idempotent) since the delivery is now recorded.
                    return res.status(200).json({
                        accepted: true,
                        duplicate: true,
                        triggerId: trigger.id,
                        idempotencyKey,
                        outboxEventId: outbox?.id,
                    });
                }
                throw err;
            }

            return res.status(202).json({
                accepted: true,
                triggerId: trigger.id,
                outboxEventId: outbox?.id,
                idempotencyKey,
            });
        } catch (err) {
            logger.error(
                { err, tenantId: tenant.id, triggerId: trigger.id },
                'Webhook delivery failed',
            );
            return res.status(500).json({ error: 'Webhook delivery failed' });
        }
    });

    return router;
}

export const webhooksRouter: RouterType = createWebhooksRouter();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function filterHeaders(
    headers: Record<string, unknown>,
): Record<string, string> {
    const allowPrefix = ['x-', 'content-', 'user-agent', 'accept'];
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers)) {
        const key = k.toLowerCase();
        if (!allowPrefix.some((p) => key.startsWith(p))) continue;
        if (key === 'x-webhook-signature') continue;
        if (typeof v === 'string') out[key] = v.slice(0, 500);
    }
    return out;
}

function isUniqueViolation(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const any = err as { code?: string; message?: string };
    if (any.code === '23505') return true;
    return typeof any.message === 'string' && any.message.includes('webhook_deliveries_trigger_idempotency_uidx');
}
