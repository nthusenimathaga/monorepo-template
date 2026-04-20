/**
 * Infobip WhatsApp API request-builder helpers.
 *
 * Reference: https://www.infobip.com/docs/api/channels/whatsapp
 */

import type {
    InfobipTenantConfig,
    SendMediaInput,
    SendTemplateInput,
    SendTextInput,
    WhatsAppMediaType,
} from '../types.js';

export interface InfobipRequest {
    url: string;
    headers: Record<string, string>;
    body: Record<string, unknown>;
}

function headers(cfg: InfobipTenantConfig): Record<string, string> {
    return {
        Authorization: `App ${cfg.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
    };
}

function joinUrl(baseUrl: string, path: string): string {
    const trimmedBase = baseUrl.replace(/\/+$/, '');
    const trimmedPath = path.startsWith('/') ? path : `/${path}`;
    return `${trimmedBase}${trimmedPath}`;
}

function normaliseRecipient(to: string): string {
    // Infobip expects digits only (no '+').
    return to.startsWith('+') ? to.slice(1) : to;
}

export function buildSendTextRequest(
    cfg: InfobipTenantConfig,
    input: SendTextInput,
): InfobipRequest {
    const body: Record<string, unknown> = {
        from: cfg.sender,
        to: normaliseRecipient(input.to),
        content: { text: input.body },
    };
    if (input.idempotencyKey) body['messageId'] = input.idempotencyKey;

    return {
        url: joinUrl(cfg.baseUrl, '/whatsapp/1/message/text'),
        headers: headers(cfg),
        body,
    };
}

export function buildSendTemplateRequest(
    cfg: InfobipTenantConfig,
    input: SendTemplateInput,
): InfobipRequest {
    const { template } = input;
    const placeholders = template.variables
        ? Object.entries(template.variables)
            .sort((a, b) => Number(a[0]) - Number(b[0]))
            .map(([, v]) => v)
        : [];

    const messageBody: Record<string, unknown> = {
        from: cfg.sender,
        to: normaliseRecipient(input.to),
        content: {
            templateName: template.name,
            templateData: {
                body: { placeholders },
            },
            language: template.languageCode,
        },
    };
    if (input.idempotencyKey) messageBody['messageId'] = input.idempotencyKey;

    return {
        url: joinUrl(cfg.baseUrl, '/whatsapp/1/message/template'),
        headers: headers(cfg),
        body: {
            messages: [messageBody],
        },
    };
}

const MEDIA_PATH: Record<WhatsAppMediaType, string> = {
    image: '/whatsapp/1/message/image',
    document: '/whatsapp/1/message/document',
    video: '/whatsapp/1/message/video',
    audio: '/whatsapp/1/message/audio',
};

export function buildSendMediaRequest(
    cfg: InfobipTenantConfig,
    input: SendMediaInput,
): InfobipRequest {
    const content: Record<string, unknown> = { mediaUrl: input.mediaUrl };
    if (input.caption && (input.mediaType === 'image' || input.mediaType === 'video' || input.mediaType === 'document')) {
        content['caption'] = input.caption;
    }
    if (input.filename && input.mediaType === 'document') {
        content['filename'] = input.filename;
    }

    const body: Record<string, unknown> = {
        from: cfg.sender,
        to: normaliseRecipient(input.to),
        content,
    };
    if (input.idempotencyKey) body['messageId'] = input.idempotencyKey;

    return {
        url: joinUrl(cfg.baseUrl, MEDIA_PATH[input.mediaType]),
        headers: headers(cfg),
        body,
    };
}

export function buildMarkReadRequest(
    cfg: InfobipTenantConfig,
    providerMessageId: string,
): InfobipRequest {
    return {
        url: joinUrl(
            cfg.baseUrl,
            `/whatsapp/1/senders/${encodeURIComponent(cfg.sender)}/message/${encodeURIComponent(providerMessageId)}/read`,
        ),
        headers: headers(cfg),
        body: {},
    };
}

/**
 * Tech Provider → Infobip `share-waba` handshake called during Embedded
 * Signup. Platform-level API key; tenant provides their WABA id after
 * completing Meta's Embedded Signup UI.
 */
export function buildShareWabaRequest(
    cfg: Pick<InfobipTenantConfig, 'baseUrl' | 'apiKey'>,
    wabaId: string,
): InfobipRequest {
    return {
        url: joinUrl(cfg.baseUrl, '/whatsapp/1/embedded-signup/registrations/share-waba'),
        headers: {
            Authorization: `App ${cfg.apiKey}`,
            'Content-Type': 'application/json',
        },
        body: { businessAccountId: wabaId },
    };
}
