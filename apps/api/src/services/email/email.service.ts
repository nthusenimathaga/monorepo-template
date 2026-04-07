import { renderEmailTemplate } from './email-template.service.js';
import { sendEmailWithResend } from './email-provider.service.js';

export interface SendTemplatedEmailInput {
    to: string;
    templateKey: string;
    tenantId?: string;
    locale?: string;
    variables?: Record<string, string>;
}

export async function sendTemplatedEmail(input: SendTemplatedEmailInput): Promise<string | null> {
    const rendered = await renderEmailTemplate({
        templateKey: input.templateKey,
        tenantId: input.tenantId,
        locale: input.locale,
        variables: input.variables,
    });

    return sendEmailWithResend({
        to: input.to,
        subject: rendered.subject,
        html: rendered.html,
    });
}
