/**
 * WhatsApp adapter entry point (Phase 7).
 *
 * Provides:
 *   - `resolveWhatsAppAdapter(cfg, deps)`: factory that returns either a
 *     `CloudApiAdapter` or `InfobipAdapter` based on `cfg.provider`.
 *   - `WhatsappChannelAdapter`: thin wrapper implementing the legacy
 *     `MessagingAdapter<TenantWhatsappCredentials>` contract so the existing
 *     `MessagingService` (email/sms) can route `channel: 'whatsapp'` without
 *     a second service object. The wrapper delegates to a provider adapter
 *     constructed per-call from caller-supplied credentials.
 *   - Re-exports of types, errors, webhook normalisers, and provider
 *     adapters for direct use by the API (webhook endpoints, signup flows)
 *     and worker (dispatch by `messageType`).
 */

import { MessagingAdapterError } from '../../errors.js';
import type {
    MessagingAdapter,
    MessagingSendInput,
    MessagingSendOutput,
} from '../../types.js';
import { CloudApiAdapter } from './cloud-api/adapter.js';
import { InfobipAdapter } from './infobip/adapter.js';
import { WhatsAppError } from './errors.js';
import type {
    AdapterDeps,
    SendMediaInput,
    SendResult,
    SendTemplateInput,
    SendTextInput,
    WhatsAppAdapter,
    WhatsAppTenantConfig,
} from './types.js';

export function resolveWhatsAppAdapter(
    cfg: WhatsAppTenantConfig,
    deps: AdapterDeps = {},
): WhatsAppAdapter {
    switch (cfg.provider) {
        case 'cloud_api':
            return new CloudApiAdapter(cfg, deps);
        case 'infobip':
            return new InfobipAdapter(cfg, deps);
        default: {
            const exhaustive: never = cfg;
            throw new Error(`Unknown WhatsApp provider: ${JSON.stringify(exhaustive)}`);
        }
    }
}

// --- Tenant credentials for the MessagingService bridge ---------------------

/**
 * Credentials shape passed through `MessagingService.send()` for the
 * `whatsapp` channel. The config is discriminated by `provider` so the
 * bridge can dispatch to the right adapter.
 */
export type TenantWhatsappCredentials = WhatsAppTenantConfig;

export interface WhatsAppSendDirective {
    messageType: 'text' | 'template' | 'media';
    text?: SendTextInput;
    template?: SendTemplateInput;
    media?: SendMediaInput;
}

/**
 * Wrap a `WhatsAppAdapter` dispatch behind the legacy `MessagingAdapter`
 * contract. The worker packages its `send_message` config into a
 * `WhatsAppSendDirective` and passes it via the `directive` field on the
 * shared `MessagingSendInput` (see `send-message.ts`).
 *
 * We piggy-back on `MessagingSendInput` without widening its type by
 * stashing the directive under `rendered.body` when it's a text message and
 * passing the full directive through a side-channel on the adapter
 * instance. Concretely: the worker calls
 * `adapter.sendDirective(directive, credentials)`. The `MessagingService`
 * never sees the directive — it is only used by the worker's whatsapp
 * branch.
 */
export class WhatsappChannelAdapter implements MessagingAdapter<TenantWhatsappCredentials> {
    readonly channel = 'whatsapp' as const;
    private readonly deps: AdapterDeps;

    constructor(deps: AdapterDeps = {}) {
        this.deps = deps;
    }

    /**
     * Legacy `MessagingAdapter.send` — NOT used by the whatsapp worker path
     * (the worker calls `sendDirective` directly). Implemented as a safety
     * net that rejects with a clear error if any caller tries to route
     * whatsapp through the email/sms entrypoint, which would strip the
     * whatsapp-specific fields (messageType, template, media, etc.).
     */
    async send(_input: MessagingSendInput, _creds: TenantWhatsappCredentials): Promise<MessagingSendOutput> {
        throw new MessagingAdapterError({
            code: 'INVALID_CONFIG',
            channel: 'whatsapp',
            message: 'WhatsApp sends must go through WhatsappChannelAdapter.sendDirective, not MessagingService.send',
        });
    }

    /**
     * Primary entrypoint used by the worker. Resolves the provider adapter
     * from credentials, dispatches by `messageType`, and converts
     * `WhatsAppError` into `MessagingAdapterError` so the worker's existing
     * error-handling pipeline can log retryability.
     */
    async sendDirective(
        directive: WhatsAppSendDirective,
        credentials: TenantWhatsappCredentials,
    ): Promise<SendResult> {
        const adapter = resolveWhatsAppAdapter(credentials, this.deps);
        try {
            switch (directive.messageType) {
                case 'text': {
                    if (!directive.text) throw whatsappConfigError('text directive missing `text`');
                    return await adapter.sendText(directive.text);
                }
                case 'template': {
                    if (!directive.template) throw whatsappConfigError('template directive missing `template`');
                    return await adapter.sendTemplate(directive.template);
                }
                case 'media': {
                    if (!directive.media) throw whatsappConfigError('media directive missing `media`');
                    return await adapter.sendMedia(directive.media);
                }
                default: {
                    const exhaustive: never = directive.messageType;
                    throw whatsappConfigError(`Unknown messageType: ${String(exhaustive)}`);
                }
            }
        } catch (err) {
            if (err instanceof WhatsAppError) {
                throw new MessagingAdapterError({
                    code: mapToMessagingCode(err.code),
                    channel: 'whatsapp',
                    message: err.message,
                    retryable: err.retryable,
                    providerStatus: err.providerStatus,
                    details: {
                        whatsappCode: err.code,
                        provider: err.provider,
                        ...(err.details ?? {}),
                    },
                });
            }
            throw err;
        }
    }
}

function whatsappConfigError(message: string): MessagingAdapterError {
    return new MessagingAdapterError({
        code: 'INVALID_CONFIG',
        channel: 'whatsapp',
        message,
    });
}

function mapToMessagingCode(
    code: WhatsAppError['code'],
): 'MISSING_CREDENTIALS' | 'INVALID_CONFIG' | 'PROVIDER_ERROR' | 'NETWORK_ERROR' {
    if (code === 'NETWORK') return 'NETWORK_ERROR';
    if (code === 'ACCESS_TOKEN_INVALID' || code === 'TENANT_NOT_CONFIGURED') return 'MISSING_CREDENTIALS';
    if (code === 'INVALID_PHONE') return 'INVALID_CONFIG';
    return 'PROVIDER_ERROR';
}

// --- Re-exports for consumers ----------------------------------------------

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
    WhatsAppLogger,
    WhatsAppMediaPayload,
    WhatsAppMediaType,
    WhatsAppProvider,
    WhatsAppTemplateRef,
    WhatsAppTenantConfig,
} from './types.js';

export { WhatsAppError, isRetryable as isWhatsAppRetryable } from './errors.js';
export type { WhatsAppErrorCode } from './errors.js';
export { CloudApiAdapter } from './cloud-api/adapter.js';
export { InfobipAdapter } from './infobip/adapter.js';
export {
    verifyChallenge as verifyCloudApiChallenge,
    verifySignature as verifyCloudApiSignature,
    normaliseCloudApiEvents,
    type NormalisedWhatsAppEvent,
    type WhatsAppEventDirection,
    type WhatsAppEventKind,
} from './cloud-api/webhook.js';
export {
    verifyInfobipSignature,
    normaliseInfobipEvents,
    extractRegistrationPayload,
    type InfobipRegistrationUpdate,
    type InfobipWebhookPayload,
} from './infobip/webhook.js';
export {
    buildShareWabaRequest,
} from './infobip/request-builder.js';
