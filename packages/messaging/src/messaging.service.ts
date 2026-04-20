import { MessagingAdapterError } from './errors.js';
import { interpolateTemplate, MessagingTemplateError } from './templating.js';
import type {
    MessageChannel,
    MessagingAdapter,
    MessagingAdapters,
    RenderedMessage,
    SendMessageRequest,
    SendMessageResult,
    TemplateVars,
    TenantEmailCredentials,
    TenantSmsCredentials,
} from './types.js';

/**
 * Entry point for `send_message` execution. Routes a `SendMessageRequest` to
 * the correct adapter, interpolates template variables, enforces the
 * `templateId` XOR `body` invariant at the service boundary, and maps any
 * underlying errors into `MessagingAdapterError`s the worker can persist.
 */
export class MessagingService {
    private readonly adapters: MessagingAdapters;

    constructor(adapters: MessagingAdapters) {
        this.adapters = adapters;
    }

    async send(request: SendMessageRequest): Promise<SendMessageResult> {
        const { channel } = request;

        if (!request.to || typeof request.to !== 'string') {
            throw new MessagingAdapterError({
                code: 'INVALID_CONFIG',
                channel,
                message: '`to` is required',
            });
        }

        let rendered: RenderedMessage;
        try {
            rendered = this.renderMessage(request);
            this.validateRendered(channel, rendered);
        } catch (err) {
            if (err instanceof MessagingAdapterError) throw err;
            if (err instanceof MessagingTemplateError) {
                throw new MessagingAdapterError({
                    code: 'TEMPLATE_ERROR',
                    channel,
                    message: err.message,
                    details: { missingVars: err.missingVars },
                });
            }
            throw err;
        }

        const adapter = this.pickAdapter(channel);
        try {
            const result = await adapter.send(
                {
                    to: request.to,
                    rendered,
                    idempotencyKey: request.idempotencyKey,
                },
                request.credentials as never,
            );

            return {
                channel,
                to: request.to,
                providerMessageId: result.providerMessageId,
                subject: rendered.subject,
                bodyPreview: rendered.body.slice(0, 160),
                rawResponse: result.rawResponse,
            };
        } catch (err) {
            if (err instanceof MessagingAdapterError) throw err;
            if (err instanceof MessagingTemplateError) {
                throw new MessagingAdapterError({
                    code: 'TEMPLATE_ERROR',
                    channel,
                    message: err.message,
                    details: { missingVars: err.missingVars },
                });
            }
            throw new MessagingAdapterError({
                code: 'PROVIDER_ERROR',
                channel,
                message: err instanceof Error ? err.message : 'Unknown messaging error',
            });
        }
    }

    private renderMessage(request: SendMessageRequest): RenderedMessage {
        const vars: TemplateVars = request.vars ?? {};

        // templateId XOR body — enforced at the caller-facing boundary.
        const hasTemplate = Boolean(request.template);
        const hasBody = Boolean(request.body);
        if (hasTemplate === hasBody) {
            throw new MessagingAdapterError({
                code: 'INVALID_CONFIG',
                channel: request.channel,
                message: hasTemplate
                    ? 'send_message cannot specify both `template` and `body` — use exactly one'
                    : 'send_message requires either `template` (templateId-resolved) or `body`',
            });
        }

        if (request.template) {
            const body = interpolateTemplate(request.template.body, vars, { strict: true });
            const subject = request.template.subject
                ? interpolateTemplate(request.template.subject, vars, { strict: true })
                : request.subject
                    ? interpolateTemplate(request.subject, vars, { strict: true })
                    : undefined;
            const html = request.template.htmlBody
                ? interpolateTemplate(request.template.htmlBody, vars, { strict: true })
                : request.htmlBody
                    ? interpolateTemplate(request.htmlBody, vars, { strict: true })
                    : undefined;
            return { subject, body, html };
        }

        const body = interpolateTemplate(request.body!, vars, { strict: true });
        const subject = request.subject
            ? interpolateTemplate(request.subject, vars, { strict: true })
            : undefined;
        const html = request.htmlBody
            ? interpolateTemplate(request.htmlBody, vars, { strict: true })
            : undefined;
        return { subject, body, html };
    }

    private validateRendered(channel: MessageChannel, rendered: RenderedMessage): void {
        if (channel === 'email' && !rendered.subject) {
            throw new MessagingAdapterError({
                code: 'INVALID_CONFIG',
                channel,
                message: 'Email sends require a subject',
            });
        }
        if (!rendered.body || rendered.body.trim().length === 0) {
            throw new MessagingAdapterError({
                code: 'INVALID_CONFIG',
                channel,
                message: 'Rendered body is empty',
            });
        }
    }

    private pickAdapter(
        channel: MessageChannel,
    ): MessagingAdapter<TenantEmailCredentials> | MessagingAdapter<TenantSmsCredentials> {
        // WhatsApp has its own adapter contract (`WhatsappChannelAdapter`)
        // invoked directly by the worker. Callers that try to route
        // whatsapp through `MessagingService.send()` (which is intended for
        // rendered text bodies with subject/body only) will get this error.
        if (channel === 'whatsapp') {
            throw new MessagingAdapterError({
                code: 'INVALID_CONFIG',
                channel,
                message: 'WhatsApp sends must go through WhatsappChannelAdapter.sendDirective, not MessagingService.send',
            });
        }
        const adapter =
            channel === 'email' ? this.adapters.email : this.adapters.sms;
        if (!adapter) {
            throw new MessagingAdapterError({
                code: 'INVALID_CONFIG',
                channel,
                message: `No adapter registered for channel '${channel}'`,
            });
        }
        return adapter;
    }
}
