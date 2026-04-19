import { and, eq } from 'drizzle-orm';
import { readFileSync } from 'node:fs';
import { env } from '../../config/env.js';
import { controlDb } from '../../db/control/client.js';
import { emailTemplates as controlEmailTemplates, tenantProjects } from '../../db/control/schema.js';
import { getTenantDb } from '../../db/tenant/client.js';
import { emailTemplates as tenantEmailTemplates } from '../../db/tenant/schema.js';
import { decrypt } from '../../utils/encryption.js';

const skeletonHtml = readFileSync(new URL('../../emails/skeleton.html', import.meta.url), 'utf8');

export interface EmailTemplateRenderInput {
    templateKey: string;
    tenantId?: string;
    locale?: string;
    variables?: Record<string, string>;
}

export interface RenderedEmail {
    subject: string;
    html: string;
}

type DbTemplateShape = {
    subject: string;
    body: string;
    signature: string;
    footer: string;
    buttonEnabled: boolean;
    buttonText: string;
};

const VAR_TOKEN_REGEX = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;

function escapeHtml(value: string): string {
    return value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

function replaceTemplateVariables(
    input: string,
    variables: Record<string, string>,
    options?: { strict?: boolean },
): string {
    return input.replace(VAR_TOKEN_REGEX, (match, variableName: string) => {
        const value = variables[variableName];
        if (value === undefined) {
            if (options?.strict) {
                throw new Error(`Missing template variable: ${variableName}`);
            }
            return match;
        }
        return escapeHtml(value);
    });
}

async function findTenantTemplate(
    tenantId: string,
    templateKey: string,
    locale: string,
): Promise<DbTemplateShape | null> {
    const project = await controlDb.query.tenantProjects.findFirst({
        where: eq(tenantProjects.tenantId, tenantId),
        columns: {
            encryptedConnString: true,
            connStringIv: true,
            connStringTag: true,
        },
    });

    if (!project?.encryptedConnString || !project.connStringIv || !project.connStringTag) {
        return null;
    }

    const connString = decrypt(project.encryptedConnString, project.connStringIv, project.connStringTag);
    const tenantDb = getTenantDb(connString, tenantId);

    const template = await tenantDb.query.emailTemplates.findFirst({
        where: and(
            eq(tenantEmailTemplates.templateKey, templateKey),
            eq(tenantEmailTemplates.locale, locale),
            eq(tenantEmailTemplates.isActive, true),
        ),
        columns: {
            subject: true,
            body: true,
            signature: true,
            footer: true,
            buttonEnabled: true,
            buttonText: true,
        },
    });

    return template ?? null;
}

async function findControlTemplate(templateKey: string, locale: string): Promise<DbTemplateShape | null> {
    const template = await controlDb.query.emailTemplates.findFirst({
        where: and(
            eq(controlEmailTemplates.templateKey, templateKey),
            eq(controlEmailTemplates.locale, locale),
            eq(controlEmailTemplates.isActive, true),
        ),
        columns: {
            subject: true,
            body: true,
            signature: true,
            footer: true,
            buttonEnabled: true,
            buttonText: true,
        },
    });

    return template ?? null;
}

function buildButtonSection(
    template: Pick<DbTemplateShape, 'buttonEnabled' | 'buttonText'>,
    variables: Record<string, string>,
): string {
    if (!template.buttonEnabled) {
        return '';
    }

    const actionUrl = variables['action_url'] || variables['link'];
    if (!actionUrl) {
        throw new Error('Missing action_url variable for template with button enabled');
    }

    const buttonText = replaceTemplateVariables(template.buttonText, variables, { strict: false });
    const safeUrl = escapeHtml(actionUrl);

    return `<div style="margin-top:24px;"><a href="${safeUrl}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#0f172a;color:#ffffff;text-decoration:none;font-weight:600;">${buttonText}</a></div>`;
}

export async function renderEmailTemplate(input: EmailTemplateRenderInput): Promise<RenderedEmail> {
    const locale = input.locale || 'en';
    const templateVars: Record<string, string> = {
        app_name: env.appName,
        ...(input.variables || {}),
    };
    const appName = templateVars['app_name'] || env.appName;

    const tenantTemplate = input.tenantId
        ? await findTenantTemplate(input.tenantId, input.templateKey, locale)
        : null;

    const template = tenantTemplate || (await findControlTemplate(input.templateKey, locale));

    if (!template) {
        throw new Error(`Email template not found for key=${input.templateKey}, locale=${locale}`);
    }

    const subject = replaceTemplateVariables(template.subject, templateVars, { strict: true });
    const body = replaceTemplateVariables(template.body, templateVars, { strict: true }).replaceAll('\n', '<br />');
    const signature = replaceTemplateVariables(template.signature, templateVars, { strict: true }).replaceAll(
        '\n',
        '<br />',
    );
    const footer = replaceTemplateVariables(template.footer, templateVars, { strict: true }).replaceAll(
        '\n',
        '<br />',
    );
    const buttonSection = buildButtonSection(template, templateVars);

    const html = skeletonHtml
        .replaceAll('{{email_subject}}', subject)
        .replaceAll('{{email_body}}', body)
        .replaceAll('{{email_signature}}', signature)
        .replaceAll('{{email_footer}}', footer)
        .replaceAll('{{email_button_section}}', buttonSection)
        .replaceAll('{{app_name}}', escapeHtml(appName));

    return {
        subject,
        html,
    };
}
