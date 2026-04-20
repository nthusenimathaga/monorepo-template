/**
 * @neon-monorepo/messaging — shared outbound messaging package.
 *
 * Consumed directly by the workflow worker to execute `send_message` steps.
 * Every outbound send in this package is driven by **tenant-owned credentials**
 * that the caller passes in; no platform env vars are read here. Callers are
 * responsible for resolving tenant secrets (e.g. via the control-db tenant
 * secrets table) and passing the decrypted values to the adapter.
 *
 * The package intentionally ships provider adapters (Resend for email, BulkSMS
 * for SMS) that mirror the existing API-side providers, so Phase 4 introduces
 * no new vendor surface. Phase 7 will add a WhatsApp adapter through the same
 * `MessagingAdapter` interface.
 */

export type {
    MessageChannel,
    MessagingSendInput,
    MessagingSendOutput,
    MessagingAdapter,
    MessagingError,
    MessagingErrorCode,
    RenderedMessage,
    TemplateVars,
    TenantEmailCredentials,
    TenantSmsCredentials,
    MessagingAdapters,
    SendMessageRequest,
    SendMessageResult,
} from './types.js';

export { MessagingAdapterError, isMessagingError } from './errors.js';
export { interpolateTemplate, MessagingTemplateError } from './templating.js';
export { ResendEmailAdapter } from './adapters/resend-email.adapter.js';
export { BulkSmsAdapter } from './adapters/bulksms.adapter.js';
export { MessagingService } from './messaging.service.js';

// --- WhatsApp (Phase 7) -----------------------------------------------------
export {
    resolveWhatsAppAdapter,
    WhatsappChannelAdapter,
    CloudApiAdapter,
    InfobipAdapter,
    WhatsAppError,
    isWhatsAppRetryable,
    verifyCloudApiChallenge,
    verifyCloudApiSignature,
    verifyInfobipSignature,
    normaliseCloudApiEvents,
    normaliseInfobipEvents,
    extractRegistrationPayload,
    buildShareWabaRequest,
} from './adapters/whatsapp/index.js';

export type {
    AdapterDeps,
    CloudApiTenantConfig,
    InfobipTenantConfig,
    MarkReadInput,
    Msisdn,
    SendMediaInput,
    SendResult,
    SendTemplateInput,
    SendTextInput,
    WhatsAppAdapter,
    WhatsAppErrorCode,
    WhatsAppLogger,
    WhatsAppMediaPayload,
    WhatsAppMediaType,
    WhatsAppProvider,
    WhatsAppTemplateRef,
    WhatsAppTenantConfig,
    TenantWhatsappCredentials,
    WhatsAppSendDirective,
    NormalisedWhatsAppEvent,
    WhatsAppEventDirection,
    WhatsAppEventKind,
    InfobipRegistrationUpdate,
    InfobipWebhookPayload,
} from './adapters/whatsapp/index.js';
