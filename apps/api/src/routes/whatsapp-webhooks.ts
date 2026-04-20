/**
 * WhatsApp integration endpoints (Phase 7).
 *
 * Routes:
 *   GET  /integrations/whatsapp/cloud-api/webhook?phone_number_id=...
 *        \u2014 Meta Cloud API handshake (`hub.challenge` echo).
 *   POST /integrations/whatsapp/cloud-api/webhook
 *        \u2014 Cloud API event deliveries (messages, statuses, quality updates).
 *   POST /integrations/whatsapp/infobip/webhook?tenantId=...
 *        \u2014 Infobip event deliveries (inbound + DLRs + registration updates).
 *   POST /integrations/whatsapp/:provider/complete-signup
 *        \u2014 Called by the frontend after Embedded Signup; persists
 *          `whatsapp_channel_state`. Body is auth-gated by the shared
 *          auth middleware when the router is re-mounted under `/api`.
 *
 * ALL WhatsApp routes are gated by `env.whatsapp.enabled` + the
 * provider-specific flag. When disabled the router returns 404s so the
 * presence of Phase 7 is invisible in production.
 *
 * Signature verification uses `express.raw()` on a per-route basis so the
 * handler receives the exact bytes Meta/Infobip signed. The global
 * `express.json()` parser runs on every other path.
 */

import crypto from 'node:crypto';
import { Router, raw as expressRaw } from 'express';
import type { Router as RouterType, Request, Response } from 'express';
import { and, eq } from 'drizzle-orm';
import {
    verifyCloudApiChallenge,
    verifyCloudApiSignature,
    verifyInfobipSignature,
    normaliseCloudApiEvents,
    normaliseInfobipEvents,
    extractRegistrationPayload,
    type NormalisedWhatsAppEvent,
} from '@neon-monorepo/messaging';
import { tenantSchema } from '@neon-monorepo/db';
import { controlDb } from '../db/control/client.js';
import { tenants as tenantsTable, tenantProjects as tenantProjectsTable } from '../db/control/schema.js';
import { decrypt } from '../utils/encryption.js';
import { getTenantDb } from '../db/tenant/client.js';
import { resolveTenantSecret } from '../services/secrets/secrets.service.js';
import { whatsappTenantCache } from '../services/whatsapp/tenant-cache.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/**
 * Resolve a tenant database connection by tenant id (used for signup) or by
 * phone_number_id (used for Cloud API webhooks — the `phone_number_id`
 * arrives inside the webhook payload and must be matched against
 * whatsapp_channel_state in EACH tenant). For the webhook path we iterate
 * tenants opportunistically; in production a reverse index (e.g. Redis
 * mapping phone_number_id \u2192 tenantId) would be faster, but correctness is
 * the priority for Phase 7.
 */
async function loadTenantDbById(tenantId: string) {
    const tenant = await controlDb.query.tenants.findFirst({
        where: eq(tenantsTable.id, tenantId),
    });
    if (!tenant || tenant.status !== 'active') return null;

    const project = await controlDb.query.tenantProjects.findFirst({
        where: eq(tenantProjectsTable.tenantId, tenant.id),
    });
    if (
        !project ||
        !project.encryptedConnString ||
        !project.connStringIv ||
        !project.connStringTag
    ) {
        return null;
    }
    const connString = decrypt(
        project.encryptedConnString,
        project.connStringIv,
        project.connStringTag,
    );
    return { tenant, db: getTenantDb(connString, tenant.id) };
}

function isUniqueViolation(err: unknown): boolean {
    return !!(err as { code?: string } | null)?.code && (err as { code: string }).code === '23505';
}

// ---------------------------------------------------------------------------
// Cloud API webhook
// ---------------------------------------------------------------------------

/**
 * Resolve the tenant for an inbound Cloud API webhook by extracting the
 * `phone_number_id` from the payload, then finding the matching
 * `whatsapp_channel_state` row. The spec\u2019s naive single-tenant mode uses
 * `env.whatsapp.cloudApiDefaultTenant` but in multi-tenant SaaS we look it
 * up by phone number.
 */
async function resolveCloudApiTenantFromPayload(
    payload: unknown,
): Promise<{ tenantId: string; db: ReturnType<typeof getTenantDb> } | null> {
    const entry = (payload as { entry?: Array<{ changes?: Array<{ value?: { metadata?: { phone_number_id?: string } } }> }> })
        .entry?.[0];
    const phoneNumberId = entry?.changes?.[0]?.value?.metadata?.phone_number_id;
    if (!phoneNumberId) return null;

    // Phase 8: process-local cache fronting the O(n) scan. A miss falls
    // back to the per-tenant scan and caches the answer (positive or
    // negative) for `ttlMs`.
    const cached = whatsappTenantCache.get(phoneNumberId);
    if (cached === null) {
        return null;
    }
    if (typeof cached === 'string') {
        const loaded = await loadTenantDbById(cached);
        if (!loaded) {
            // Tenant was disabled since we last cached — evict and re-scan.
            whatsappTenantCache.invalidate(phoneNumberId);
        } else {
            return { tenantId: cached, db: loaded.db };
        }
    }

    // Scan tenants. For small-to-mid tenant counts this is O(n) per webhook;
    // Phase 8 adds the cache above to amortise the cost across retries.
    const allTenants = await controlDb.select({ id: tenantsTable.id }).from(tenantsTable);
    for (const { id } of allTenants) {
        const loaded = await loadTenantDbById(id);
        if (!loaded) continue;
        const row = await loaded.db
            .select({ id: tenantSchema.whatsappChannelState.id })
            .from(tenantSchema.whatsappChannelState)
            .where(
                and(
                    eq(tenantSchema.whatsappChannelState.provider, 'cloud_api'),
                    eq(tenantSchema.whatsappChannelState.phoneNumberId, phoneNumberId),
                ),
            )
            .limit(1);
        if (row[0]) {
            whatsappTenantCache.set(phoneNumberId, id);
            return { tenantId: id, db: loaded.db };
        }
    }
    whatsappTenantCache.setNegative(phoneNumberId);
    return null;
}

async function persistEventWithDedupe(
    db: ReturnType<typeof getTenantDb>,
    provider: 'cloud_api' | 'infobip',
    event: NormalisedWhatsAppEvent,
): Promise<{ duplicate: boolean; outboxEventId: string | null }> {
    try {
        return await db.transaction(async (tx) => {
            const [outbox] = await tx
                .insert(tenantSchema.outboxEvents)
                .values({
                    eventType: 'whatsapp.message',
                    aggregateType: 'whatsapp_event',
                    aggregateId: crypto.randomUUID(),
                    payloadJson: {
                        provider,
                        kind: event.kind,
                        wamid: event.wamid,
                        phoneNumberId: event.phoneNumberId,
                        wabaId: event.wabaId,
                        from: event.from,
                        to: event.to,
                        direction: event.direction,
                        messageType: event.messageType,
                        status: event.status,
                        timestamp: event.timestamp,
                        payload: event.payload,
                    },
                })
                .returning();

            try {
                await tx.insert(tenantSchema.whatsappInboundEvents).values({
                    provider,
                    // WAMID is the de-dupe key. Status events may carry null
                    // wamid (e.g. phone_number_quality_update); fall back to
                    // a synthetic, kind-scoped id so the unique constraint
                    // still works without collapsing legitimately different
                    // events into one row.
                    wamid: event.wamid ?? `${event.kind}:${crypto.randomUUID()}`,
                    kind: event.kind,
                    phoneNumberId: event.phoneNumberId ?? null,
                    wabaId: event.wabaId ?? null,
                    fromAddress: event.from ?? null,
                    toAddress: event.to ?? null,
                    direction: event.direction ?? null,
                    messageType: event.messageType ?? null,
                    status: event.status ?? null,
                    payload: event.payload as Record<string, unknown>,
                    outboxEventId: outbox?.id ?? null,
                });
            } catch (err) {
                if (isUniqueViolation(err)) {
                    const dup = new Error('DUPLICATE_EVENT');
                    (dup as unknown as { code: string }).code = 'DUPLICATE_EVENT';
                    throw dup;
                }
                throw err;
            }

            return { duplicate: false, outboxEventId: outbox?.id ?? null };
        });
    } catch (err) {
        if ((err as { code?: string } | null)?.code === 'DUPLICATE_EVENT') {
            return { duplicate: true, outboxEventId: null };
        }
        throw err;
    }
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

export function createWhatsappWebhooksRouter(): RouterType {
    const router = Router();

    // Feature flag gate. If Phase 7 is disabled the router acts as a no-op.
    router.use((req, res, next) => {
        if (!env.whatsapp.enabled) {
            return res.status(404).json({ error: 'Not Found' });
        }
        next();
    });

    // ---- Cloud API handshake (GET) ---------------------------------------
    router.get('/cloud-api/webhook', async (req: Request, res: Response) => {
        if (!env.whatsapp.enableCloudApi) {
            return res.status(404).json({ error: 'Not Found' });
        }

        // We need the tenant to look up their configured verify token. The
        // handshake URL must include a tenantId query param supplied at
        // Embedded Signup time: `?tenantId=xxx`. We cannot derive it from
        // payload because the handshake has no body.
        const tenantId = (req.query['tenantId'] as string | undefined) ?? '';
        if (!tenantId) {
            return res.status(400).send('Missing tenantId');
        }
        const verifyToken = await resolveTenantSecret(
            controlDb,
            tenantId,
            'messaging.whatsapp.cloud_api.webhook_verify_token',
        );
        if (!verifyToken) {
            return res.status(404).send('Tenant not configured');
        }

        const challenge = verifyCloudApiChallenge(
            { webhookVerifyToken: verifyToken },
            {
                mode: req.query['hub.mode'] as string | undefined,
                token: req.query['hub.verify_token'] as string | undefined,
                challenge: req.query['hub.challenge'] as string | undefined,
            },
        );

        if (!challenge) {
            return res.status(403).send('Forbidden');
        }
        return res.status(200).send(challenge);
    });

    // ---- Cloud API events (POST) -----------------------------------------
    router.post(
        '/cloud-api/webhook',
        expressRaw({ type: '*/*', limit: '1mb' }),
        async (req: Request, res: Response) => {
            if (!env.whatsapp.enableCloudApi) {
                return res.status(404).json({ error: 'Not Found' });
            }

            const rawBody: Buffer = Buffer.isBuffer(req.body)
                ? req.body
                : Buffer.from('');
            let parsed: unknown;
            try {
                parsed = JSON.parse(rawBody.toString('utf8') || '{}');
            } catch {
                return res.status(400).json({ error: 'Invalid JSON' });
            }

            const signature = req.header('x-hub-signature-256') ?? '';

            const resolved = await resolveCloudApiTenantFromPayload(parsed);
            if (!resolved) {
                // No tenant configured for this phone_number_id. Respond 200
                // so Meta stops retrying (we cannot process it), but log.
                logger.warn({ payload: parsed }, 'whatsapp.cloud_api webhook from unknown phone_number_id');
                return res.status(200).json({ accepted: true, unknown: true });
            }

            const appSecret = await resolveTenantSecret(
                controlDb,
                resolved.tenantId,
                'messaging.whatsapp.cloud_api.app_secret',
            );
            if (!appSecret) {
                return res.status(500).json({ error: 'Tenant app secret unavailable' });
            }
            const sigOk = verifyCloudApiSignature(
                { appSecret },
                rawBody,
                signature,
            );
            if (!sigOk) {
                return res.status(401).json({ error: 'Invalid signature' });
            }

            const events = normaliseCloudApiEvents(
                parsed as Parameters<typeof normaliseCloudApiEvents>[0],
            );
            let duplicates = 0;
            for (const evt of events) {
                try {
                    const r = await persistEventWithDedupe(resolved.db, 'cloud_api', evt);
                    if (r.duplicate) duplicates += 1;
                } catch (err) {
                    logger.error(
                        { err, tenantId: resolved.tenantId, wamid: evt.wamid },
                        'whatsapp.cloud_api event persist failed',
                    );
                    // Respond 500 so Meta retries. The dedupe table makes
                    // retries safe.
                    return res.status(500).json({ error: 'Persist failed' });
                }
            }

            return res.status(200).json({
                accepted: true,
                count: events.length,
                duplicates,
            });
        },
    );

    // ---- Infobip events (POST) -------------------------------------------
    router.post(
        '/infobip/webhook',
        expressRaw({ type: '*/*', limit: '1mb' }),
        async (req: Request, res: Response) => {
            if (!env.whatsapp.enableInfobip) {
                return res.status(404).json({ error: 'Not Found' });
            }
            // Infobip webhooks are per-tenant: the tenantId is supplied as a
            // query param on the callback URL configured at signup.
            const tenantId = (req.query['tenantId'] as string | undefined) ?? '';
            if (!tenantId) {
                return res.status(400).json({ error: 'Missing tenantId' });
            }

            const rawBody: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
            let parsed: unknown;
            try {
                parsed = JSON.parse(rawBody.toString('utf8') || '{}');
            } catch {
                return res.status(400).json({ error: 'Invalid JSON' });
            }

            const loaded = await loadTenantDbById(tenantId);
            if (!loaded) {
                return res.status(404).json({ error: 'Tenant not found' });
            }

            const webhookSecret = await resolveTenantSecret(
                controlDb,
                tenantId,
                'messaging.whatsapp.infobip.webhook_secret',
            );
            if (!webhookSecret) {
                return res.status(500).json({ error: 'Tenant webhook secret unavailable' });
            }
            const signature =
                req.header('x-infobip-signature') ?? req.header('x-signature') ?? '';
            const sigOk = verifyInfobipSignature(
                { webhookSecret },
                rawBody,
                signature,
            );
            if (!sigOk) {
                return res.status(401).json({ error: 'Invalid signature' });
            }

            // Registration update (Tech Provider model). These arrive on the
            // same callback URL as messages; we detect them by shape.
            const reg = extractRegistrationPayload(
                parsed as Parameters<typeof extractRegistrationPayload>[0],
            );
            if (reg) {
                await loaded.db
                    .insert(tenantSchema.whatsappChannelState)
                    .values({
                        provider: 'infobip',
                        wabaId: reg.wabaId ?? null,
                        phoneNumberId: reg.senders?.[0]?.phoneNumberId ?? reg.wabaId ?? 'pending',
                        displayNumber: reg.senders?.[0]?.displayPhoneNumber ?? null,
                        status:
                            reg.status === 'FINISHED'
                                ? 'active'
                                : reg.status === 'FAILED'
                                    ? 'failed'
                                    : 'pending',
                        metadata: reg as unknown as Record<string, unknown>,
                        lastSyncAt: new Date(),
                    })
                    .onConflictDoUpdate({
                        target: [
                            tenantSchema.whatsappChannelState.provider,
                            tenantSchema.whatsappChannelState.phoneNumberId,
                        ],
                        set: {
                            status:
                                reg.status === 'FINISHED'
                                    ? 'active'
                                    : reg.status === 'FAILED'
                                        ? 'failed'
                                        : 'pending',
                            wabaId: reg.wabaId ?? null,
                            metadata: reg as unknown as Record<string, unknown>,
                            lastSyncAt: new Date(),
                            updatedAt: new Date(),
                        },
                    });
                return res.status(200).json({ accepted: true, kind: 'registration' });
            }

            const events = normaliseInfobipEvents(
                parsed as Parameters<typeof normaliseInfobipEvents>[0],
            );
            let duplicates = 0;
            for (const evt of events) {
                try {
                    const r = await persistEventWithDedupe(loaded.db, 'infobip', evt);
                    if (r.duplicate) duplicates += 1;
                } catch (err) {
                    logger.error(
                        { err, tenantId, wamid: evt.wamid },
                        'whatsapp.infobip event persist failed',
                    );
                    return res.status(500).json({ error: 'Persist failed' });
                }
            }

            return res.status(200).json({ accepted: true, count: events.length, duplicates });
        },
    );

    return router;
}

export const whatsappWebhooksRouter: RouterType = createWhatsappWebhooksRouter();
