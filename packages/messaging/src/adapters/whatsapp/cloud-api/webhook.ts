/**
 * Meta Cloud API webhook verification + normaliser.
 *
 * Two entry points:
 *   - `verifyChallenge`: constant-time compare of the verify token against
 *     the tenant-configured value; echo `hub.challenge` when matched.
 *   - `verifySignature` + `normaliseEvent`: validate `X-Hub-Signature-256`
 *     using the tenant app secret, then extract inbound + status events in
 *     the shared shape consumed by the outbox/Phase 5 dispatcher.
 *
 * Both functions are pure — no network, no DB. The API route layer owns
 * de-dupe (via Redis / DB) and the outbox write.
 */

import crypto from 'node:crypto';
import type { CloudApiTenantConfig } from '../types.js';

/**
 * Verify Meta's webhook subscription handshake. Returns the challenge string
 * when the verify token matches, or `null` when the request should be
 * rejected with 403.
 */
export function verifyChallenge(
    cfg: Pick<CloudApiTenantConfig, 'webhookVerifyToken'>,
    params: { mode?: string | undefined; token?: string | undefined; challenge?: string | undefined },
): string | null {
    if (params.mode !== 'subscribe') return null;
    if (!params.token || !params.challenge) return null;

    const a = Buffer.from(params.token);
    const b = Buffer.from(cfg.webhookVerifyToken);
    if (a.length !== b.length) return null;
    try {
        if (!crypto.timingSafeEqual(a, b)) return null;
    } catch {
        return null;
    }
    return params.challenge;
}

/**
 * Verify `X-Hub-Signature-256 = sha256=HEX(HMAC-SHA256(app_secret, rawBody))`.
 * Returns `true` on match. `signatureHeader` may include the `sha256=` prefix.
 */
export function verifySignature(
    cfg: Pick<CloudApiTenantConfig, 'appSecret'>,
    rawBody: string | Buffer,
    signatureHeader: string | undefined | null,
): boolean {
    if (!signatureHeader) return false;
    const normalised = signatureHeader.trim().toLowerCase().replace(/^sha256=/, '');
    const expected = crypto
        .createHmac('sha256', cfg.appSecret)
        .update(rawBody)
        .digest('hex');
    if (expected.length !== normalised.length) return false;
    try {
        return crypto.timingSafeEqual(
            Buffer.from(expected, 'hex'),
            Buffer.from(normalised, 'hex'),
        );
    } catch {
        return false;
    }
}

// --- Event normalisation ----------------------------------------------------

export type WhatsAppEventDirection = 'inbound' | 'outbound';

export type WhatsAppEventKind =
    | 'message'
    | 'status'
    | 'phone_number_quality_update'
    | 'account_update'
    | 'unknown';

export interface NormalisedWhatsAppEvent {
    provider: 'cloud_api' | 'infobip';
    kind: WhatsAppEventKind;
    wamid: string | null;
    phoneNumberId: string | null;
    wabaId: string | null;
    from: string | null;
    to: string | null;
    direction: WhatsAppEventDirection | null;
    messageType: string | null;
    status: string | null;
    timestamp: string | null;
    payload: Record<string, unknown>;
}

interface CloudApiWebhookPayload {
    object?: string;
    entry?: Array<{
        id?: string;
        changes?: Array<{
            field?: string;
            value?: {
                messaging_product?: string;
                metadata?: { phone_number_id?: string; display_phone_number?: string };
                messages?: Array<Record<string, unknown>>;
                statuses?: Array<Record<string, unknown>>;
                contacts?: Array<Record<string, unknown>>;
            } & Record<string, unknown>;
        }>;
    }>;
}

/**
 * Extract 0..N normalised events from a Cloud API webhook payload.
 *
 * Cloud API can bundle multiple `entry[]` and multiple `changes[]` per
 * request. We emit one event per `messages[]` / `statuses[]` item so the
 * outbox write is 1:1 with a business event.
 */
export function normaliseCloudApiEvents(
    payload: CloudApiWebhookPayload,
): NormalisedWhatsAppEvent[] {
    const events: NormalisedWhatsAppEvent[] = [];
    const entries = payload.entry ?? [];

    for (const entry of entries) {
        const wabaId = entry.id ?? null;
        for (const change of entry.changes ?? []) {
            const field = change.field;
            const value = change.value ?? {};

            if (field === 'phone_number_quality_update') {
                events.push({
                    provider: 'cloud_api',
                    kind: 'phone_number_quality_update',
                    wamid: null,
                    phoneNumberId: (value.metadata as { phone_number_id?: string } | undefined)?.phone_number_id ?? null,
                    wabaId,
                    from: null,
                    to: null,
                    direction: null,
                    messageType: null,
                    status: (value['event'] as string | undefined) ?? null,
                    timestamp: null,
                    payload: value as Record<string, unknown>,
                });
                continue;
            }

            if (field === 'account_update' || field === 'account_alerts' || field === 'account_review_update') {
                events.push({
                    provider: 'cloud_api',
                    kind: 'account_update',
                    wamid: null,
                    phoneNumberId: null,
                    wabaId,
                    from: null,
                    to: null,
                    direction: null,
                    messageType: null,
                    status: null,
                    timestamp: null,
                    payload: value as Record<string, unknown>,
                });
                continue;
            }

            const metadata = value.metadata ?? {};
            const phoneNumberId = metadata.phone_number_id ?? null;
            const displayNumber = metadata.display_phone_number ?? null;

            for (const msg of value.messages ?? []) {
                const wamid = (msg['id'] as string | undefined) ?? null;
                const from = (msg['from'] as string | undefined) ?? null;
                const messageType = (msg['type'] as string | undefined) ?? null;
                const timestamp = (msg['timestamp'] as string | undefined) ?? null;
                events.push({
                    provider: 'cloud_api',
                    kind: 'message',
                    wamid,
                    phoneNumberId,
                    wabaId,
                    from,
                    to: displayNumber,
                    direction: 'inbound',
                    messageType,
                    status: null,
                    timestamp,
                    payload: msg,
                });
            }

            for (const status of value.statuses ?? []) {
                const wamid = (status['id'] as string | undefined) ?? null;
                const recipient = (status['recipient_id'] as string | undefined) ?? null;
                events.push({
                    provider: 'cloud_api',
                    kind: 'status',
                    wamid,
                    phoneNumberId,
                    wabaId,
                    from: displayNumber,
                    to: recipient,
                    direction: 'outbound',
                    messageType: null,
                    status: (status['status'] as string | undefined) ?? null,
                    timestamp: (status['timestamp'] as string | undefined) ?? null,
                    payload: status,
                });
            }
        }
    }

    return events;
}
