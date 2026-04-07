import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';

export interface SendEmailInput {
    to: string;
    subject: string;
    html: string;
}

interface ResendErrorResponse {
    message?: string;
}

interface ResendSuccessResponse {
    id?: string;
}

export async function sendEmailWithResend(input: SendEmailInput): Promise<string | null> {
    const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${env.email.resendApiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            from: env.email.from,
            to: [input.to],
            subject: input.subject,
            html: input.html,
            reply_to: env.email.replyTo,
        }),
    });

    if (!response.ok) {
        const errorBody = (await response.json().catch(() => ({}))) as ResendErrorResponse;
        throw new Error(`Resend send failed: ${errorBody.message || response.statusText}`);
    }

    const successBody = (await response.json()) as ResendSuccessResponse;
    const messageId = successBody.id || null;
    logger.info({ to: input.to, messageId }, 'Email sent via Resend');
    return messageId;
}
