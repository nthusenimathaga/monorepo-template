import { MessagingAdapterError } from '../errors.js';
import type {
    MessagingAdapter,
    MessagingSendInput,
    MessagingSendOutput,
    TenantSmsCredentials,
} from '../types.js';

interface BulkSmsSuccess {
    id?: string;
}

interface BulkSmsError {
    code?: number;
    description?: string;
}

const BULKSMS_ENDPOINT = 'https://api.bulksms.com/v1/messages';

/**
 * BulkSMS adapter. Uses caller-supplied `tokenId`/`tokenSecret` (resolved
 * from tenant secrets) — never reads from `process.env`.
 */
export class BulkSmsAdapter implements MessagingAdapter<TenantSmsCredentials> {
    readonly channel = 'sms' as const;

    async send(
        input: MessagingSendInput,
        credentials: TenantSmsCredentials,
    ): Promise<MessagingSendOutput> {
        if (!credentials.tokenId || !credentials.tokenSecret) {
            throw new MessagingAdapterError({
                code: 'MISSING_CREDENTIALS',
                channel: 'sms',
                message: 'BulkSMS adapter requires tokenId and tokenSecret in tenant credentials',
            });
        }

        const authHeader = Buffer.from(
            `${credentials.tokenId}:${credentials.tokenSecret}`,
        ).toString('base64');

        const payload: { to: string; body: string; from?: string } = {
            to: input.to,
            body: input.rendered.body,
        };
        if (credentials.from) payload.from = credentials.from;

        let response: Response;
        try {
            response = await fetch(BULKSMS_ENDPOINT, {
                method: 'POST',
                headers: {
                    Authorization: `Basic ${authHeader}`,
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
                channel: 'sms',
                message: err instanceof Error ? err.message : 'Network error',
                retryable: true,
            });
        }

        if (!response.ok) {
            const body = (await response.json().catch(() => ({}))) as BulkSmsError;
            throw new MessagingAdapterError({
                code: 'PROVIDER_ERROR',
                channel: 'sms',
                message: `BulkSMS send failed: ${body.description ?? response.statusText}`,
                retryable: response.status >= 500 || response.status === 429,
                providerStatus: response.status,
                details: body as Record<string, unknown>,
            });
        }

        const body = (await response.json().catch(() => ({}))) as BulkSmsSuccess;
        return {
            providerMessageId: body.id ?? null,
            rawResponse: body as Record<string, unknown>,
        };
    }
}
