/**
 * Normalised WhatsApp error taxonomy.
 *
 * Both providers map their native error bodies into `WhatsAppErrorCode` so
 * the worker retry policy is provider-agnostic. See the `retryable()` helper
 * for which codes drive the worker's exponential backoff.
 */

import type { WhatsAppProvider } from './types.js';

export type WhatsAppErrorCode =
    | 'RECIPIENT_NOT_ON_WHATSAPP'
    | 'OUTSIDE_24H_WINDOW'
    | 'TEMPLATE_NOT_APPROVED'
    | 'TEMPLATE_PARAM_MISMATCH'
    | 'INVALID_PHONE'
    | 'RATE_LIMITED'
    | 'THROTTLED_PAIR'
    | 'ACCESS_TOKEN_INVALID'
    | 'QUALITY_FLAGGED'
    | 'UPSTREAM_5XX'
    | 'NETWORK'
    | 'TENANT_NOT_CONFIGURED'
    | 'UNKNOWN';

const RETRYABLE_CODES: ReadonlySet<WhatsAppErrorCode> = new Set<WhatsAppErrorCode>([
    'RATE_LIMITED',
    'THROTTLED_PAIR',
    'UPSTREAM_5XX',
    'NETWORK',
]);

export function isRetryable(code: WhatsAppErrorCode): boolean {
    return RETRYABLE_CODES.has(code);
}

export interface WhatsAppErrorOpts {
    code: WhatsAppErrorCode;
    provider: WhatsAppProvider;
    message: string;
    providerStatus?: number;
    details?: Record<string, unknown>;
}

/**
 * Thrown by adapters on any non-success outcome. Callers can read `.code` to
 * decide retry-vs-surface without having to pattern-match on provider native
 * error shapes.
 */
export class WhatsAppError extends Error {
    readonly code: WhatsAppErrorCode;
    readonly provider: WhatsAppProvider;
    readonly providerStatus?: number;
    readonly details?: Record<string, unknown>;

    constructor(opts: WhatsAppErrorOpts) {
        super(opts.message);
        this.name = 'WhatsAppError';
        this.code = opts.code;
        this.provider = opts.provider;
        this.providerStatus = opts.providerStatus;
        this.details = opts.details;
    }

    get retryable(): boolean {
        return isRetryable(this.code);
    }

    toJSON(): Record<string, unknown> {
        return {
            code: this.code,
            provider: this.provider,
            message: this.message,
            providerStatus: this.providerStatus,
            retryable: this.retryable,
            details: this.details,
        };
    }
}
