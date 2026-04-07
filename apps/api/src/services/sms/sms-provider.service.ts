import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';

export interface SendSmsInput {
    to: string;
    body: string;
}

interface BulkSmsErrorResponse {
    code?: number;
    description?: string;
}

interface BulkSmsSuccessResponse {
    id?: string;
}

export async function sendSmsWithBulkSms(input: SendSmsInput): Promise<string | null> {
    const authHeader = Buffer.from(
        `${env.sms.bulksmsTokenId}:${env.sms.bulksmsTokenSecret}`,
    ).toString('base64');

    const payload: { to: string; body: string; from?: string } = {
        to: input.to,
        body: input.body,
    };

    if (env.sms.from) {
        payload.from = env.sms.from;
    }

    const response = await fetch('https://api.bulksms.com/v1/messages', {
        method: 'POST',
        headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
    });

    if (!response.ok) {
        const errorBody = (await response.json().catch(() => ({}))) as BulkSmsErrorResponse;
        throw new Error(
            `BulkSMS send failed: ${errorBody.description || response.statusText}`
        );
    }

    const successBody = (await response.json()) as BulkSmsSuccessResponse;
    const messageId = successBody.id || null;
    logger.info({ to: input.to, messageId }, 'SMS sent via BulkSMS');
    return messageId;
}
