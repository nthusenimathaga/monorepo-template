import type { MessageChannel, MessagingError, MessagingErrorCode } from './types.js';

/**
 * Error thrown by adapters and the messaging service. Carries a `toError()`
 * method so callers can persist a structured failure record without losing
 * the classification (code/retryable/providerStatus).
 */
export class MessagingAdapterError extends Error {
    readonly code: MessagingErrorCode;
    readonly channel: MessageChannel;
    readonly retryable: boolean;
    readonly providerStatus?: number;
    readonly details?: Record<string, unknown>;

    constructor(opts: {
        code: MessagingErrorCode;
        channel: MessageChannel;
        message: string;
        retryable?: boolean;
        providerStatus?: number;
        details?: Record<string, unknown>;
    }) {
        super(opts.message);
        this.name = 'MessagingAdapterError';
        this.code = opts.code;
        this.channel = opts.channel;
        this.retryable = opts.retryable ?? false;
        this.providerStatus = opts.providerStatus;
        this.details = opts.details;
    }

    toError(): MessagingError {
        return {
            code: this.code,
            message: this.message,
            channel: this.channel,
            retryable: this.retryable,
            providerStatus: this.providerStatus,
            details: this.details,
        };
    }
}

export function isMessagingError(value: unknown): value is MessagingAdapterError {
    return value instanceof MessagingAdapterError;
}
