/**
 * Infobip webhook verification + normaliser.
 *
 * Infobip signs outbound webhook deliveries using a shared secret configured
 * per-callback in the Infobip portal. This module provides signature
 * verification and a normaliser that produces the same
 * `NormalisedWhatsAppEvent` shape used by the Cloud API path so the outbox
 * write is provider-uniform.
 */

import crypto from 'node:crypto';
import type { NormalisedWhatsAppEvent } from '../cloud-api/webhook.js';
import type { InfobipTenantConfig } from '../types.js';

export type { NormalisedWhatsAppEvent } from '../cloud-api/webhook.js';

/**
 * HMAC-SHA256 signature verification. Infobip sends the signature as a
 * hex-encoded digest in an `X-Infobip-Signature` / `X-Signature` header
 * (configurable per-callback).
 */
export function verifyInfobipSignature(
    cfg: Pick<InfobipTenantConfig, 'webhookSecret'>,
    rawBody: string | Buffer,
    signatureHeader: string | undefined | null,
): boolean {
    if (!signatureHeader) return false;
    const normalised = signatureHeader.trim().toLowerCase().replace(/^sha256=/, '');
    const expected = crypto
        .createHmac('sha256', cfg.webhookSecret)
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

// --- Webhook payload types (structural only) --------------------------------

interface InfobipInboundResult {
    from?: string;
    to?: string;
    messageId?: string;
    message?: { type?: string } & Record<string, unknown>;
    receivedAt?: string;
}

interface InfobipStatusResult {
    bulkId?: string;
    messageId?: string;
    to?: string;
    from?: string;
    sentAt?: string;
    doneAt?: string;
    status?: { groupName?: string; name?: string };
}

interface InfobipRegistrationPayload {
    status?: 'IN_PROGRESS' | 'FINISHED' | 'FAILED';
    wabaId?: string;
    senders?: Array<{
        phoneNumberId?: string;
        displayPhoneNumber?: string;
    }>;
    registrationInfo?: Record<string, unknown>;
}

export interface InfobipWebhookPayload {
    results?: Array<InfobipInboundResult | InfobipStatusResult>;
    messageCount?: number;
    // Registration webhook variant — lives on the same endpoint; see
    // `extractRegistrationPayload`.
    status?: string;
    wabaId?: string;
    senders?: Array<{ phoneNumberId?: string; displayPhoneNumber?: string }>;
    registrationInfo?: Record<string, unknown>;
}

function isStatusResult(r: InfobipInboundResult | InfobipStatusResult): r is InfobipStatusResult {
    return 'status' in r && typeof (r as InfobipStatusResult).status === 'object';
}

/**
 * Normalise Infobip inbound / delivery-status events into the shared event
 * shape. Registration status events are handled separately by
 * `extractRegistrationPayload` and returned to the caller so the API route
 * can update `whatsapp_channel_state` instead of writing to the outbox.
 */
export function normaliseInfobipEvents(
    payload: InfobipWebhookPayload,
): NormalisedWhatsAppEvent[] {
    const out: NormalisedWhatsAppEvent[] = [];
    const results = payload.results ?? [];

    for (const r of results) {
        if (isStatusResult(r)) {
            out.push({
                provider: 'infobip',
                kind: 'status',
                wamid: r.messageId ?? null,
                phoneNumberId: null,
                wabaId: null,
                from: r.from ?? null,
                to: r.to ?? null,
                direction: 'outbound',
                messageType: null,
                status: r.status?.groupName ?? r.status?.name ?? null,
                timestamp: r.doneAt ?? r.sentAt ?? null,
                payload: r as unknown as Record<string, unknown>,
            });
            continue;
        }

        out.push({
            provider: 'infobip',
            kind: 'message',
            wamid: r.messageId ?? null,
            phoneNumberId: null,
            wabaId: null,
            from: r.from ?? null,
            to: r.to ?? null,
            direction: 'inbound',
            messageType: r.message?.type ?? null,
            status: null,
            timestamp: r.receivedAt ?? null,
            payload: r as unknown as Record<string, unknown>,
        });
    }

    return out;
}

export interface InfobipRegistrationUpdate {
    status: 'IN_PROGRESS' | 'FINISHED' | 'FAILED';
    wabaId?: string;
    senders?: Array<{ phoneNumberId?: string; displayPhoneNumber?: string }>;
    registrationInfo?: Record<string, unknown>;
}

/**
 * Detect and extract an Infobip registration-status webhook. Returns `null`
 * when the payload is a regular message/status event.
 */
export function extractRegistrationPayload(
    payload: InfobipWebhookPayload,
): InfobipRegistrationUpdate | null {
    const status = payload.status;
    if (status !== 'IN_PROGRESS' && status !== 'FINISHED' && status !== 'FAILED') {
        return null;
    }
    const result: InfobipRegistrationUpdate = { status };
    if (payload.wabaId) result.wabaId = payload.wabaId;
    if (payload.senders) result.senders = payload.senders;
    if (payload.registrationInfo) result.registrationInfo = payload.registrationInfo;
    return result;
}
