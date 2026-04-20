/**
 * Cloud API adapter — sends through `graph.facebook.com`.
 *
 * Credentials come entirely from the tenant vault (`CloudApiTenantConfig`).
 * Neither this adapter nor any caller reads `process.env` for tenant-scoped
 * secrets.
 */

import { WhatsAppError } from '../errors.js';
import type {
    AdapterDeps,
    CloudApiTenantConfig,
    MarkReadInput,
    SendMediaInput,
    SendResult,
    SendTemplateInput,
    SendTextInput,
    WhatsAppAdapter,
} from '../types.js';
import {
    buildMarkReadRequest,
    buildSendMediaRequest,
    buildSendTemplateRequest,
    buildSendTextRequest,
    type CloudApiRequest,
} from './request-builder.js';
import { mapCloudApiError, mapCloudApiSuccess } from './response-mapper.js';

export class CloudApiAdapter implements WhatsAppAdapter {
    readonly provider = 'cloud_api' as const;
    private readonly cfg: CloudApiTenantConfig;
    private readonly fetchImpl: typeof fetch;

    constructor(cfg: CloudApiTenantConfig, deps: AdapterDeps = {}) {
        this.cfg = cfg;
        this.fetchImpl = deps.fetchImpl ?? fetch;
    }

    async sendText(input: SendTextInput): Promise<SendResult> {
        return this.execute(buildSendTextRequest(this.cfg, input), input.idempotencyKey);
    }

    async sendTemplate(input: SendTemplateInput): Promise<SendResult> {
        return this.execute(buildSendTemplateRequest(this.cfg, input), input.idempotencyKey);
    }

    async sendMedia(input: SendMediaInput): Promise<SendResult> {
        return this.execute(buildSendMediaRequest(this.cfg, input), input.idempotencyKey);
    }

    async markRead(input: MarkReadInput): Promise<void> {
        await this.execute(buildMarkReadRequest(this.cfg, input.providerMessageId));
    }

    private async execute(req: CloudApiRequest, idempotencyKey?: string): Promise<SendResult> {
        const headers = { ...req.headers };
        if (idempotencyKey) {
            // Cloud API ignores unknown headers; we still forward one for
            // audit correlation in provider access logs.
            headers['Idempotency-Key'] = idempotencyKey;
        }

        let response: Response;
        try {
            response = await this.fetchImpl(req.url, {
                method: 'POST',
                headers,
                body: JSON.stringify(req.body),
            });
        } catch (err) {
            throw new WhatsAppError({
                code: 'NETWORK',
                provider: 'cloud_api',
                message: err instanceof Error ? err.message : 'Network error',
            });
        }

        const text = await response.text();
        let parsed: unknown = null;
        if (text.length > 0) {
            try {
                parsed = JSON.parse(text);
            } catch {
                // leave as null; error mapper will surface via providerStatus
            }
        }

        if (!response.ok) {
            throw mapCloudApiError(response.status, parsed as { error?: { message?: string; code?: number } } | null);
        }

        const mapped = mapCloudApiSuccess(parsed ?? {});
        return {
            provider: 'cloud_api',
            providerMessageId: mapped.providerMessageId,
            status: mapped.status,
            rawResponse: mapped.raw,
        };
    }
}
