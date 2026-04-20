/**
 * Infobip response-body → WhatsAppError / SendResult mapping.
 */

import { WhatsAppError, type WhatsAppErrorCode } from '../errors.js';

interface InfobipErrorBody {
    requestError?: {
        serviceException?: {
            messageId?: string;
            text?: string;
        };
    };
}

interface InfobipSingleSuccess {
    messageId?: string;
    status?: {
        groupId?: number;
        groupName?: string;
        id?: number;
        name?: string;
        description?: string;
    };
    to?: string;
}

interface InfobipBulkSuccess {
    messages?: InfobipSingleSuccess[];
    bulkId?: string;
}

type InfobipSuccess = InfobipSingleSuccess | InfobipBulkSuccess;

export interface MappedSuccess {
    providerMessageId: string | null;
    status: string;
    raw: Record<string, unknown>;
}

/**
 * Map a 4xx/5xx Infobip error body to `WhatsAppError`.
 *
 * Infobip returns `messageId` (service-exception id, not message id) — e.g.
 * `NOT_ENOUGH_CREDITS`, `NUMBER_NOT_ON_WHATSAPP`. We use the service
 * exception id as the primary discriminator and fall back to HTTP status.
 */
export function mapInfobipError(status: number, body: InfobipErrorBody | null): WhatsAppError {
    const svc = body?.requestError?.serviceException ?? {};
    const svcId = (svc.messageId ?? '').toUpperCase();
    const message = svc.text ?? `Infobip error (HTTP ${status})`;

    let mapped: WhatsAppErrorCode = 'UNKNOWN';
    if (status >= 500) {
        mapped = 'UPSTREAM_5XX';
    } else if (svcId.includes('UNAUTHORIZED') || svcId === 'INVALID_API_KEY' || status === 401) {
        mapped = 'ACCESS_TOKEN_INVALID';
    } else if (svcId === 'NUMBER_NOT_ON_WHATSAPP' || svcId === 'RECIPIENT_NOT_FOUND') {
        mapped = 'RECIPIENT_NOT_ON_WHATSAPP';
    } else if (svcId.includes('TEMPLATE') && svcId.includes('NOT_FOUND')) {
        mapped = 'TEMPLATE_NOT_APPROVED';
    } else if (svcId.includes('TEMPLATE') && (svcId.includes('PARAM') || svcId.includes('PLACEHOLDER'))) {
        mapped = 'TEMPLATE_PARAM_MISMATCH';
    } else if (svcId === 'OUTSIDE_ALLOWED_WINDOW' || svcId === 'RE_ENGAGEMENT_REQUIRED') {
        mapped = 'OUTSIDE_24H_WINDOW';
    } else if (status === 429 || svcId.includes('TOO_MANY_REQUESTS')) {
        mapped = 'RATE_LIMITED';
    } else if (svcId === 'INVALID_DESTINATION' || svcId === 'INVALID_PHONE_NUMBER') {
        mapped = 'INVALID_PHONE';
    }

    return new WhatsAppError({
        code: mapped,
        provider: 'infobip',
        message,
        providerStatus: status,
        details: { infobipServiceId: svcId || null, body: body as Record<string, unknown> | null | undefined },
    });
}

export function mapInfobipSuccess(body: unknown): MappedSuccess {
    const raw = (body ?? {}) as InfobipSuccess;
    const first = 'messages' in raw && Array.isArray(raw.messages) && raw.messages.length > 0
        ? raw.messages[0]!
        : (raw as InfobipSingleSuccess);

    return {
        providerMessageId: first.messageId ?? null,
        status: first.status?.groupName ?? first.status?.name ?? 'PENDING',
        raw: raw as Record<string, unknown>,
    };
}
