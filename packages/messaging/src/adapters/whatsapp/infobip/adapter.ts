/**
 * Infobip WhatsApp adapter.
 */

import { WhatsAppError } from '../errors.js';
import type {
    AdapterDeps,
    InfobipTenantConfig,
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
    buildShareWabaRequest,
    type InfobipRequest,
} from './request-builder.js';
import { mapInfobipError, mapInfobipSuccess } from './response-mapper.js';

export class InfobipAdapter implements WhatsAppAdapter {
    readonly provider = 'infobip' as const;
    private readonly cfg: InfobipTenantConfig;
    private readonly fetchImpl: typeof fetch;

    constructor(cfg: InfobipTenantConfig, deps: AdapterDeps = {}) {
        this.cfg = cfg;
        this.fetchImpl = deps.fetchImpl ?? fetch;
    }

    async sendText(input: SendTextInput): Promise<SendResult> {
        return this.execute(buildSendTextRequest(this.cfg, input));
    }

    async sendTemplate(input: SendTemplateInput): Promise<SendResult> {
        return this.execute(buildSendTemplateRequest(this.cfg, input));
    }

    async sendMedia(input: SendMediaInput): Promise<SendResult> {
        return this.execute(buildSendMediaRequest(this.cfg, input));
    }

    async markRead(input: MarkReadInput): Promise<void> {
        await this.execute(buildMarkReadRequest(this.cfg, input.providerMessageId));
    }

    /**
     * Platform-level Embedded Signup handshake. Exposed for the API route
     * layer that completes Infobip signup after Meta's Embedded Signup
     * dialog returns a WABA id.
     */
    async shareWaba(wabaId: string): Promise<Record<string, unknown>> {
        const req = buildShareWabaRequest(this.cfg, wabaId);
        return this.executeRaw(req);
    }

    private async execute(req: InfobipRequest): Promise<SendResult> {
        const parsed = await this.executeRaw(req);
        const mapped = mapInfobipSuccess(parsed);
        return {
            provider: 'infobip',
            providerMessageId: mapped.providerMessageId,
            status: mapped.status,
            rawResponse: mapped.raw,
        };
    }

    private async executeRaw(req: InfobipRequest): Promise<Record<string, unknown>> {
        let response: Response;
        try {
            response = await this.fetchImpl(req.url, {
                method: 'POST',
                headers: req.headers,
                body: JSON.stringify(req.body),
            });
        } catch (err) {
            throw new WhatsAppError({
                code: 'NETWORK',
                provider: 'infobip',
                message: err instanceof Error ? err.message : 'Network error',
            });
        }

        const text = await response.text();
        let parsed: unknown = null;
        if (text.length > 0) {
            try {
                parsed = JSON.parse(text);
            } catch {
                // leave null — error mapper surfaces the raw HTTP status
            }
        }

        if (!response.ok) {
            throw mapInfobipError(response.status, parsed as { requestError?: { serviceException?: { messageId?: string; text?: string } } } | null);
        }

        return (parsed ?? {}) as Record<string, unknown>;
    }
}
