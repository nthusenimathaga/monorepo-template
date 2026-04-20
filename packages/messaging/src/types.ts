/**
 * Public types for the messaging package. Kept dependency-free so consumers
 * (worker, tests, and any future API callers) can import them without pulling
 * in Node-only modules.
 */

export type MessageChannel = 'email' | 'sms' | 'whatsapp';

/**
 * Variable bag for template interpolation. Every value is stringified before
 * substitution so templates stay deterministic across channels.
 */
export type TemplateVars = Record<string, string | number | boolean | null | undefined>;

export interface RenderedMessage {
    /** Interpolated subject line. Required for `email`, unused for `sms`. */
    subject?: string;
    /** Interpolated plaintext body. Always populated. */
    body: string;
    /** Pre-rendered HTML body for email (optional). */
    html?: string;
}

export interface TenantEmailCredentials {
    /** Resend (or compatible) API key, resolved from tenant secrets. */
    apiKey: string;
    /** From address. Must be a domain the tenant has verified with the provider. */
    from: string;
    /** Optional reply-to address. */
    replyTo?: string;
}

export interface TenantSmsCredentials {
    /** BulkSMS token-id / api-user equivalent. */
    tokenId: string;
    /** BulkSMS token-secret / api-password equivalent. */
    tokenSecret: string;
    /** Sender id / from number. Optional — provider-default when omitted. */
    from?: string;
}

export interface MessagingSendInput {
    /** Destination address (email or E.164 phone number). */
    to: string;
    rendered: RenderedMessage;
    /**
     * Stable idempotency key derived from the caller. Providers that support
     * idempotency headers will use this; others log it for traceability.
     */
    idempotencyKey?: string;
}

export interface MessagingSendOutput {
    /** Provider-assigned message id (may be null when the provider does not return one). */
    providerMessageId: string | null;
    /** Raw provider response snippet (for log attribution). */
    rawResponse?: Record<string, unknown>;
}

export type MessagingErrorCode =
    | 'MISSING_CREDENTIALS'
    | 'INVALID_CONFIG'
    | 'PROVIDER_ERROR'
    | 'TEMPLATE_ERROR'
    | 'NETWORK_ERROR';

export interface MessagingError {
    code: MessagingErrorCode;
    message: string;
    channel: MessageChannel;
    retryable: boolean;
    providerStatus?: number;
    details?: Record<string, unknown>;
}

/**
 * Adapter contract. Each channel implementation gets its own credentials type
 * and is responsible for translating provider-specific failures into a
 * `MessagingError` via `MessagingAdapterError`.
 */
export interface MessagingAdapter<TCredentials> {
    readonly channel: MessageChannel;
    send(
        input: MessagingSendInput,
        credentials: TCredentials,
    ): Promise<MessagingSendOutput>;
}

/**
 * Grouped adapters passed to `MessagingService` at construction time.
 * Having an explicit shape (rather than a Map) lets TypeScript enforce
 * that each known channel has a matching adapter.
 */
export interface MessagingAdapters {
    email?: MessagingAdapter<TenantEmailCredentials>;
    sms?: MessagingAdapter<TenantSmsCredentials>;
}

/**
 * High-level `send_message` request produced by the worker step handler. The
 * caller is responsible for resolving `to` (from trigger payload / context),
 * picking `templateId` XOR `body`, and passing tenant credentials.
 */
export interface SendMessageRequest {
    channel: MessageChannel;
    to: string;
    subject?: string;
    body?: string;
    htmlBody?: string;
    vars?: TemplateVars;
    template?: {
        subject?: string;
        body: string;
        htmlBody?: string;
    };
    credentials: TenantEmailCredentials | TenantSmsCredentials;
    idempotencyKey?: string;
}

export interface SendMessageResult {
    channel: MessageChannel;
    to: string;
    providerMessageId: string | null;
    subject?: string;
    bodyPreview: string;
    rawResponse?: Record<string, unknown>;
}
