import { MessagingAdapterError } from '../errors.js';
import type {
    MessagingAdapter,
    MessagingSendInput,
    MessagingSendOutput,
    TenantEmailCredentials,
} from '../types.js';

interface ResendSuccess {
    id?: string;
}

interface ResendErrorBody {
    message?: string;
    name?: string;
}

const RESEND_ENDPOINT = 'https://api.resend.com/emails';

/**
 * Resend email adapter. Uses the caller-supplied `apiKey` (resolved from
 * tenant secrets) — never reads from `process.env`.
 *
 * Transient failures (HTTP 5xx and network errors) are flagged
 * `retryable: true` so the worker step handler can decide whether to retry
 * via the normal step retry machinery.
 */
export class ResendEmailAdapter implements MessagingAdapter<TenantEmailCredentials> {
    readonly channel = 'email' as const;

    async send(
        input: MessagingSendInput,
        credentials: TenantEmailCredentials,
    ): Promise<MessagingSendOutput> {
        if (!credentials.apiKey || !credentials.from) {
            throw new MessagingAdapterError({
                code: 'MISSING_CREDENTIALS',
                channel: 'email',
                message: 'Resend adapter requires apiKey and from address in tenant credentials',
            });
        }

        if (!input.rendered.subject) {
            throw new MessagingAdapterError({
                code: 'INVALID_CONFIG',
                channel: 'email',
                message: 'Email sends require a subject',
            });
        }

        const payload = {
            from: credentials.from,
            to: [input.to],
            subject: input.rendered.subject,
            html: input.rendered.html ?? textToHtml(input.rendered.body),
            reply_to: credentials.replyTo,
        };

        let response: Response;
        try {
            response = await fetch(RESEND_ENDPOINT, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${credentials.apiKey}`,
                    'Content-Type': 'application/json',
                    ...(input.idempotencyKey
                        ? { 'Idempotency-Key': input.idempotencyKey }
                        : {}),
                },
                body: JSON.stringify(payload),
            });
        } catch (err) {
            throw new MessagingAdapterError({
                code: 'NETWORK_ERROR',
                channel: 'email',
                message: err instanceof Error ? err.message : 'Network error',
                retryable: true,
            });
        }

        if (!response.ok) {
            const body = (await response.json().catch(() => ({}))) as ResendErrorBody;
            throw new MessagingAdapterError({
                code: 'PROVIDER_ERROR',
                channel: 'email',
                message: `Resend send failed: ${body.message ?? response.statusText}`,
                retryable: response.status >= 500 || response.status === 429,
                providerStatus: response.status,
                details: body as Record<string, unknown>,
            });
        }

        const body = (await response.json().catch(() => ({}))) as ResendSuccess;
        return {
            providerMessageId: body.id ?? null,
            rawResponse: body as Record<string, unknown>,
        };
    }
}

function textToHtml(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br />');
}
