/**
 * WhatsApp adapter contracts (Phase 7).
 *
 * Two providers ship behind one interface:
 *   - `cloud_api`: direct Meta Cloud API (`graph.facebook.com`).
 *   - `infobip`: Infobip WhatsApp channel (Tech Provider model).
 *
 * Provider selection is per-tenant. The worker resolves `WhatsAppTenantConfig`
 * from the tenant vault, then `resolveWhatsAppAdapter(cfg, deps)` dispatches
 * to the concrete adapter. Neither the worker nor the config schema carries
 * the `provider` discriminator out to the workflow DAG — everything
 * downstream is provider-agnostic.
 */

export type WhatsAppProvider = 'cloud_api' | 'infobip';

/** E.164 recipient MSISDN (digits only or `+` prefixed). */
export type Msisdn = string;

/** Approved WhatsApp template reference. */
export interface WhatsAppTemplateRef {
    name: string;
    languageCode: string;
    /**
     * Positional variables for body parameters (`{{1}}`, `{{2}}`, …). Keys
     * are index strings (`"1"`, `"2"`, …) — mirrors Meta's body-component
     * parameter schema.
     */
    variables?: Record<string, string>;
}

export type WhatsAppMediaType = 'image' | 'document' | 'video' | 'audio';

export interface WhatsAppMediaPayload {
    mediaType: WhatsAppMediaType;
    mediaUrl: string;
    caption?: string;
    filename?: string;
}

export interface SendTextInput {
    to: Msisdn;
    body: string;
    idempotencyKey?: string;
}

export interface SendTemplateInput {
    to: Msisdn;
    template: WhatsAppTemplateRef;
    idempotencyKey?: string;
}

export interface SendMediaInput extends WhatsAppMediaPayload {
    to: Msisdn;
    idempotencyKey?: string;
}

export interface MarkReadInput {
    providerMessageId: string;
}

/**
 * Normalised send result. Both adapters map their native response shape into
 * this structure before returning.
 */
export interface SendResult {
    provider: WhatsAppProvider;
    /** WhatsApp wamid (Cloud API) or Infobip messageId. */
    providerMessageId: string | null;
    /**
     * Provider-reported delivery group at accept time. Usually `PENDING` /
     * `ACCEPTED`; terminal status arrives later via webhook.
     */
    status: string;
    rawResponse?: Record<string, unknown>;
}

export interface WhatsAppAdapter {
    readonly provider: WhatsAppProvider;
    sendText(input: SendTextInput): Promise<SendResult>;
    sendTemplate(input: SendTemplateInput): Promise<SendResult>;
    sendMedia(input: SendMediaInput): Promise<SendResult>;
    markRead?(input: MarkReadInput): Promise<void>;
}

// --- Provider-specific tenant configs (discriminated union) -----------------

export interface CloudApiTenantConfig {
    provider: 'cloud_api';
    wabaId: string;
    phoneNumberId: string;
    displayPhoneNumber?: string;
    businessToken: string;
    webhookVerifyToken: string;
    appSecret: string;
    graphApiVersion: string; // e.g. 'v20.0'
}

export interface InfobipTenantConfig {
    provider: 'infobip';
    baseUrl: string; // platform subdomain, e.g. 'https://xxxxx.api.infobip.com'
    apiKey: string;
    sender: string; // display phone number, digits only
    wabaId?: string;
    phoneNumberId?: string;
    webhookSecret: string;
}

export type WhatsAppTenantConfig = CloudApiTenantConfig | InfobipTenantConfig;

// --- Adapter construction ---------------------------------------------------

/**
 * Minimal logger contract (structurally compatible with Pino / console).
 */
export interface WhatsAppLogger {
    debug?: (obj: unknown, msg?: string) => void;
    info?: (obj: unknown, msg?: string) => void;
    warn?: (obj: unknown, msg?: string) => void;
    error?: (obj: unknown, msg?: string) => void;
}

export interface AdapterDeps {
    /** Injected fetch (stubbed in tests). Defaults to global `fetch`. */
    fetchImpl?: typeof fetch;
    /** Injected wall-clock (for deterministic tests). */
    now?: () => Date;
    /** Optional logger. */
    logger?: WhatsAppLogger;
}
