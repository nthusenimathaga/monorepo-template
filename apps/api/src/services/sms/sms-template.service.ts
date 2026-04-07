import { and, eq } from 'drizzle-orm';
import { env } from '../../config/env.js';
import { controlDb } from '../../db/control/client.js';
import { smsTemplates as controlSmsTemplates, tenantProjects } from '../../db/control/schema.js';
import { getTenantDb } from '../../db/tenant/client.js';
import { smsTemplates as tenantSmsTemplates } from '../../db/tenant/schema.js';
import { decrypt } from '../../utils/encryption.js';

export interface SmsTemplateRenderInput {
    templateKey: string;
    tenantId?: string;
    locale?: string;
    variables?: Record<string, string>;
}

export interface RenderedSms {
    body: string;
}

type DbTemplateShape = {
    body: string;
};

const VAR_TOKEN_REGEX = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;

function replaceTemplateVariables(
    input: string,
    variables: Record<string, string>,
    options?: { strict?: boolean },
): string {
    return input.replace(VAR_TOKEN_REGEX, (match, variableName: string) => {
        const value = variables[variableName];
        if (value === undefined) {
            if (options?.strict) {
                throw new Error(`Missing SMS template variable: ${variableName}`);
            }
            return match;
        }
        return value;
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

    const template = await tenantDb.query.smsTemplates.findFirst({
        where: and(
            eq(tenantSmsTemplates.templateKey, templateKey),
            eq(tenantSmsTemplates.locale, locale),
            eq(tenantSmsTemplates.isActive, true),
        ),
        columns: {
            body: true,
        },
    });

    return template ?? null;
}

async function findControlTemplate(templateKey: string, locale: string): Promise<DbTemplateShape | null> {
    const template = await controlDb.query.smsTemplates.findFirst({
        where: and(
            eq(controlSmsTemplates.templateKey, templateKey),
            eq(controlSmsTemplates.locale, locale),
            eq(controlSmsTemplates.isActive, true),
        ),
        columns: {
            body: true,
        },
    });

    return template ?? null;
}

export async function renderSmsTemplate(input: SmsTemplateRenderInput): Promise<RenderedSms> {
    const locale = input.locale || 'en';
    const templateVars: Record<string, string> = {
        app_name: env.appName,
        ...(input.variables || {}),
    };

    const tenantTemplate = input.tenantId
        ? await findTenantTemplate(input.tenantId, input.templateKey, locale)
        : null;

    const template = tenantTemplate || (await findControlTemplate(input.templateKey, locale));

    if (!template) {
        throw new Error(`SMS template not found for key=${input.templateKey}, locale=${locale}`);
    }

    const body = replaceTemplateVariables(template.body, templateVars, { strict: true });

    return {
        body,
    };
}
