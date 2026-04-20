/**
 * Meta Cloud API request-builder helpers. Pure functions so they can be
 * golden-tested without a fetch stub.
 */

import type {
    CloudApiTenantConfig,
    SendMediaInput,
    SendTemplateInput,
    SendTextInput,
} from '../types.js';

export interface CloudApiRequest {
    url: string;
    headers: Record<string, string>;
    body: Record<string, unknown>;
}

function endpoint(cfg: CloudApiTenantConfig): string {
    return `https://graph.facebook.com/${cfg.graphApiVersion}/${cfg.phoneNumberId}/messages`;
}

function authHeaders(cfg: CloudApiTenantConfig): Record<string, string> {
    return {
        Authorization: `Bearer ${cfg.businessToken}`,
        'Content-Type': 'application/json',
    };
}

function normaliseRecipient(to: string): string {
    // Cloud API accepts raw digits (no '+'). Strip + if present.
    return to.startsWith('+') ? to.slice(1) : to;
}

export function buildSendTextRequest(
    cfg: CloudApiTenantConfig,
    input: SendTextInput,
): CloudApiRequest {
    return {
        url: endpoint(cfg),
        headers: authHeaders(cfg),
        body: {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: normaliseRecipient(input.to),
            type: 'text',
            text: { body: input.body, preview_url: false },
        },
    };
}

export function buildSendTemplateRequest(
    cfg: CloudApiTenantConfig,
    input: SendTemplateInput,
): CloudApiRequest {
    const { template } = input;
    const parameters = template.variables
        ? Object.entries(template.variables)
            .sort((a, b) => Number(a[0]) - Number(b[0]))
            .map(([, value]) => ({ type: 'text', text: value }))
        : [];

    const components = parameters.length > 0
        ? [{ type: 'body', parameters }]
        : undefined;

    const body: Record<string, unknown> = {
        messaging_product: 'whatsapp',
        to: normaliseRecipient(input.to),
        type: 'template',
        template: {
            name: template.name,
            language: { code: template.languageCode },
            ...(components ? { components } : {}),
        },
    };

    return {
        url: endpoint(cfg),
        headers: authHeaders(cfg),
        body,
    };
}

export function buildSendMediaRequest(
    cfg: CloudApiTenantConfig,
    input: SendMediaInput,
): CloudApiRequest {
    const mediaObj: Record<string, unknown> = { link: input.mediaUrl };
    if (input.caption && (input.mediaType === 'image' || input.mediaType === 'video' || input.mediaType === 'document')) {
        mediaObj['caption'] = input.caption;
    }
    if (input.filename && input.mediaType === 'document') {
        mediaObj['filename'] = input.filename;
    }

    return {
        url: endpoint(cfg),
        headers: authHeaders(cfg),
        body: {
            messaging_product: 'whatsapp',
            to: normaliseRecipient(input.to),
            type: input.mediaType,
            [input.mediaType]: mediaObj,
        },
    };
}

export function buildMarkReadRequest(
    cfg: CloudApiTenantConfig,
    providerMessageId: string,
): CloudApiRequest {
    return {
        url: endpoint(cfg),
        headers: authHeaders(cfg),
        body: {
            messaging_product: 'whatsapp',
            status: 'read',
            message_id: providerMessageId,
        },
    };
}
