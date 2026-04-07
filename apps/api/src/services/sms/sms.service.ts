import { renderSmsTemplate } from './sms-template.service.js';
import { sendSmsWithBulkSms } from './sms-provider.service.js';

export interface SendTemplatedSmsInput {
    to: string;
    templateKey: string;
    tenantId?: string;
    locale?: string;
    variables?: Record<string, string>;
}

export async function sendTemplatedSms(input: SendTemplatedSmsInput): Promise<string | null> {
    const rendered = await renderSmsTemplate({
        templateKey: input.templateKey,
        tenantId: input.tenantId,
        locale: input.locale,
        variables: input.variables,
    });

    return sendSmsWithBulkSms({
        to: input.to,
        body: rendered.body,
    });
}
