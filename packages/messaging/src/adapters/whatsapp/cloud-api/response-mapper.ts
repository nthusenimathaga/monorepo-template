/**
 * Meta Cloud API error-body → WhatsAppError mapping.
 *
 * Reference: https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes
 */

import { WhatsAppError, type WhatsAppErrorCode } from '../errors.js';

interface CloudApiErrorBody {
    error?: {
        message?: string;
        code?: number;
        error_subcode?: number;
        error_data?: { details?: string };
        fbtrace_id?: string;
    };
}

interface CloudApiSuccessBody {
    messages?: Array<{ id?: string }>;
    contacts?: Array<{ input?: string; wa_id?: string }>;
}

export interface MappedSuccess {
    providerMessageId: string | null;
    status: string;
    raw: Record<string, unknown>;
}

/**
 * Map a 4xx/5xx Cloud API error body to `WhatsAppError`. Retryable codes are
 * decided by the error taxonomy, not by HTTP status alone.
 */
export function mapCloudApiError(
    status: number,
    body: CloudApiErrorBody | null,
): WhatsAppError {
    const err = body?.error ?? {};
    const code = err.code;
    const subcode = err.error_subcode;
    const message = err.message ?? `Cloud API error (HTTP ${status})`;
    const details = body ? (body as unknown as Record<string, unknown>) : undefined;

    // Map by Meta numeric error codes. References:
    //   190      → invalid / expired access token
    //   131056   → pair rate-limited (throttled for this sender/recipient)
    //   131047   → re-engagement / outside 24h window (template required)
    //   131026   → recipient not on WhatsApp / message undeliverable
    //   131051   → unsupported message type
    //   132000   → template param mismatch
    //   132001   → template does not exist / not approved
    //   132005   → template translation language not enabled
    //   130429   → rate limit
    //   131031   → account-level restriction (quality flagged)
    //   368      → temporarily blocked for policy violations
    let mapped: WhatsAppErrorCode = 'UNKNOWN';
    if (status >= 500) {
        mapped = 'UPSTREAM_5XX';
    } else if (code === 190) {
        mapped = 'ACCESS_TOKEN_INVALID';
    } else if (code === 130429 || code === 131048) {
        mapped = 'RATE_LIMITED';
    } else if (code === 131056) {
        mapped = 'THROTTLED_PAIR';
    } else if (code === 131047) {
        mapped = 'OUTSIDE_24H_WINDOW';
    } else if (code === 131026) {
        mapped = 'RECIPIENT_NOT_ON_WHATSAPP';
    } else if (code === 132000) {
        mapped = 'TEMPLATE_PARAM_MISMATCH';
    } else if (code === 132001 || code === 132005 || code === 132012) {
        mapped = 'TEMPLATE_NOT_APPROVED';
    } else if (code === 131031 || code === 368) {
        mapped = 'QUALITY_FLAGGED';
    } else if (code === 100 && /phone/i.test(message)) {
        mapped = 'INVALID_PHONE';
    } else if (status === 429) {
        mapped = 'RATE_LIMITED';
    }

    return new WhatsAppError({
        code: mapped,
        provider: 'cloud_api',
        message,
        providerStatus: status,
        details: { metaCode: code, metaSubcode: subcode, body: details },
    });
}

/**
 * Extract the first-message id and a coarse accept-time status from a
 * successful Cloud API response.
 */
export function mapCloudApiSuccess(body: unknown): MappedSuccess {
    const typed = body as CloudApiSuccessBody;
    const providerMessageId = typed?.messages?.[0]?.id ?? null;
    return {
        providerMessageId,
        status: 'ACCEPTED',
        raw: (typed ?? {}) as Record<string, unknown>,
    };
}
