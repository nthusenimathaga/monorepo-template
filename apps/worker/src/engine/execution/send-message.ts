/**
 * Worker `send_message` step handler (Phase 4).
 *
 * Resolves the tenant template (if any), picks the tenant adapter
 * credentials from the control-db tenant secrets store, performs the send
 * via `@neon-monorepo/messaging`, and writes a `communication_logs` row
 * capturing the attempt outcome. Retries are driven by the normal step
 * retry machinery in `index.ts` — this handler only reports success/failure
 * along with the error's retryability so the caller can decide.
 */

import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { tenantSchema } from '@neon-monorepo/db';
import {
    MessagingService,
    ResendEmailAdapter,
    BulkSmsAdapter,
    MessagingAdapterError,
    interpolateTemplate,
    type MessageChannel,
    type SendMessageRequest,
    type SendMessageResult,
    type TemplateVars,
    type TenantEmailCredentials,
    type TenantSmsCredentials,
} from '@neon-monorepo/messaging';
import type { WorkflowStep, StepExecutionResult } from '../../types/workflow.js';
import type { ToolExecutionRuntime } from '../tools/tool-registry.js';
import { logger } from '../../config/logger.js';

/** Tenant-secret keys used by `send_message`. */
export const MESSAGING_SECRET_KEYS = {
    emailApiKey: 'messaging.email.api_key',
    emailFrom: 'messaging.email.from',
    emailReplyTo: 'messaging.email.reply_to',
    smsTokenId: 'messaging.sms.token_id',
    smsTokenSecret: 'messaging.sms.token_secret',
    smsFrom: 'messaging.sms.from',
} as const;

interface SendMessageConfig {
    channel: MessageChannel;
    to: string;
    subject?: string;
    body?: string;
    htmlBody?: string;
    templateId?: string;
    templateKey?: string;
    locale?: string;
    vars?: TemplateVars;
    idempotencyKey?: string;
}

type DbTemplate = {
    subject?: string | null;
    body: string;
};

/**
 * Default service wired with the Resend (email) and BulkSMS (sms) adapters.
 * Exposed as a singleton so the worker does not allocate a new object per
 * step execution. Tests inject their own service via `overrides.service`.
 */
const DEFAULT_SERVICE = new MessagingService({
    email: new ResendEmailAdapter(),
    sms: new BulkSmsAdapter(),
});

export interface SendMessageDeps {
    service?: MessagingService;
    /**
     * Override template resolution. When omitted the handler reads from
     * `tenantSchema.emailTemplates` / `tenantSchema.smsTemplates`.
     */
    resolveTemplate?: (
        runtime: ToolExecutionRuntime,
        channel: MessageChannel,
        ref: { templateId?: string; templateKey?: string; locale?: string },
    ) => Promise<DbTemplate | null>;
    /** Override the communication_logs writer for tests. */
    writeCommunicationLog?: (
        runtime: ToolExecutionRuntime,
        entry: CommunicationLogEntry,
    ) => Promise<void>;
    /** Override wall-clock for deterministic tests. */
    now?: () => Date;
}

export interface CommunicationLogEntry {
    channel: MessageChannel;
    to: string;
    status: 'sent' | 'failed';
    subject?: string;
    bodyPreview?: string;
    providerMessageId?: string | null;
    errorCode?: string;
    errorMessage?: string;
    idempotencyKey?: string;
    metadata?: Record<string, unknown>;
    sentAt?: Date;
}

/**
 * Execute a `send_message` step.
 */
export async function executeSendMessageStep(
    step: WorkflowStep,
    context: Record<string, unknown>,
    runtime: ToolExecutionRuntime,
    deps: SendMessageDeps = {},
): Promise<StepExecutionResult> {
    const parsed = parseConfig(step.config);
    if (!parsed.ok) {
        return { success: false, error: parsed.error };
    }
    const cfg = parsed.value;
    const service = deps.service ?? DEFAULT_SERVICE;
    const now = deps.now ?? (() => new Date());

    // Resolve recipient + vars against the workflow context.
    const vars: TemplateVars = { ...(cfg.vars ?? {}) };
    // Shallow-flatten context keys prefixed with their step id so templates
    // can do `{{trigger.email}}` / `{{step_key.foo}}` without deep traversal.
    for (const [stepId, output] of Object.entries(context)) {
        if (output && typeof output === 'object') {
            for (const [k, v] of Object.entries(output as Record<string, unknown>)) {
                if (
                    typeof v === 'string' ||
                    typeof v === 'number' ||
                    typeof v === 'boolean' ||
                    v === null
                ) {
                    vars[`${stepId}.${k}`] = v as TemplateVars[string];
                }
            }
        }
    }

    const to = interpolateTemplate(cfg.to, vars);
    if (!to || to.includes('{{')) {
        return {
            success: false,
            error: {
                code: 'INVALID_RECIPIENT',
                message: `Unable to resolve recipient for send_message step (got: ${to})`,
            },
        };
    }

    const idempotencyKey =
        cfg.idempotencyKey ??
        `${runtime.workflowRunId}:${runtime.stepKey}:${step.id}`;

    // Build the messaging request.
    let request: SendMessageRequest;
    try {
        const credentials = await resolveTenantCredentials(cfg.channel, runtime);
        const template = cfg.templateId || cfg.templateKey
            ? await (deps.resolveTemplate ?? defaultResolveTemplate)(runtime, cfg.channel, {
                templateId: cfg.templateId,
                templateKey: cfg.templateKey,
                locale: cfg.locale,
            })
            : null;

        if ((cfg.templateId || cfg.templateKey) && !template) {
            return {
                success: false,
                error: {
                    code: 'TEMPLATE_NOT_FOUND',
                    message: `No ${cfg.channel} template found for templateId=${cfg.templateId ?? ''} templateKey=${cfg.templateKey ?? ''}`,
                },
            };
        }

        request = {
            channel: cfg.channel,
            to,
            subject: cfg.subject,
            body: template ? undefined : cfg.body,
            htmlBody: cfg.htmlBody,
            template: template
                ? {
                    subject: template.subject ?? undefined,
                    body: template.body,
                }
                : undefined,
            vars,
            credentials,
            idempotencyKey,
        };
    } catch (err) {
        if (err instanceof MessagingAdapterError) {
            await writeLog(runtime, deps, {
                channel: cfg.channel,
                to,
                status: 'failed',
                subject: cfg.subject,
                bodyPreview: cfg.body?.slice(0, 160),
                errorCode: err.code,
                errorMessage: err.message,
                idempotencyKey,
                metadata: { stage: 'prepare', details: err.details },
            });
            return { success: false, error: { code: err.code, message: err.message, details: err.details } };
        }
        throw err;
    }

    // Execute the send.
    let result: SendMessageResult;
    try {
        result = await service.send(request);
    } catch (err) {
        const messagingErr =
            err instanceof MessagingAdapterError
                ? err
                : new MessagingAdapterError({
                    code: 'PROVIDER_ERROR',
                    channel: cfg.channel,
                    message: err instanceof Error ? err.message : 'Unknown messaging error',
                });

        await writeLog(runtime, deps, {
            channel: cfg.channel,
            to,
            status: 'failed',
            subject: request.subject ?? request.template?.subject,
            bodyPreview: (request.body ?? request.template?.body ?? '').slice(0, 160),
            errorCode: messagingErr.code,
            errorMessage: messagingErr.message,
            idempotencyKey,
            metadata: {
                stage: 'send',
                retryable: messagingErr.retryable,
                providerStatus: messagingErr.providerStatus,
                details: messagingErr.details,
            },
        });

        return {
            success: false,
            error: {
                code: messagingErr.code,
                message: messagingErr.message,
                details: {
                    retryable: messagingErr.retryable,
                    providerStatus: messagingErr.providerStatus,
                    ...(messagingErr.details ?? {}),
                },
            },
        };
    }

    await writeLog(runtime, deps, {
        channel: result.channel,
        to: result.to,
        status: 'sent',
        subject: result.subject,
        bodyPreview: result.bodyPreview,
        providerMessageId: result.providerMessageId,
        idempotencyKey,
        sentAt: now(),
        metadata: { rawResponse: result.rawResponse },
    });

    return {
        success: true,
        output: {
            channel: result.channel,
            to: result.to,
            providerMessageId: result.providerMessageId,
            subject: result.subject,
            status: 'sent' as const,
        },
    };
}

// --- Helpers ---

type ParseResult =
    | { ok: true; value: SendMessageConfig }
    | { ok: false; error: { code: string; message: string; details?: Record<string, unknown> } };

function parseConfig(raw: Record<string, unknown> | undefined): ParseResult {
    if (!raw || typeof raw !== 'object') {
        return { ok: false, error: { code: 'INVALID_SEND_MESSAGE_CONFIG', message: 'config is required' } };
    }
    const channel = raw['channel'];
    if (channel !== 'email' && channel !== 'sms') {
        return {
            ok: false,
            error: {
                code: 'INVALID_SEND_MESSAGE_CONFIG',
                message: `channel must be 'email' or 'sms' (got ${String(channel)})`,
            },
        };
    }
    const to = raw['to'];
    if (typeof to !== 'string' || to.length === 0) {
        return {
            ok: false,
            error: { code: 'INVALID_SEND_MESSAGE_CONFIG', message: '`to` is required' },
        };
    }
    const vars = (raw['vars'] as TemplateVars | undefined) ?? undefined;
    return {
        ok: true,
        value: {
            channel,
            to,
            subject: typeof raw['subject'] === 'string' ? (raw['subject'] as string) : undefined,
            body: typeof raw['body'] === 'string' ? (raw['body'] as string) : undefined,
            htmlBody: typeof raw['htmlBody'] === 'string' ? (raw['htmlBody'] as string) : undefined,
            templateId: typeof raw['templateId'] === 'string' ? (raw['templateId'] as string) : undefined,
            templateKey: typeof raw['templateKey'] === 'string' ? (raw['templateKey'] as string) : undefined,
            locale: typeof raw['locale'] === 'string' ? (raw['locale'] as string) : undefined,
            vars,
            idempotencyKey:
                typeof raw['idempotencyKey'] === 'string' ? (raw['idempotencyKey'] as string) : undefined,
        },
    };
}

async function resolveTenantCredentials(
    channel: MessageChannel,
    runtime: ToolExecutionRuntime,
): Promise<TenantEmailCredentials | TenantSmsCredentials> {
    if (channel === 'email') {
        const [apiKey, from, replyTo] = await Promise.all([
            runtime.resolveSecret(MESSAGING_SECRET_KEYS.emailApiKey),
            runtime.resolveSecret(MESSAGING_SECRET_KEYS.emailFrom),
            runtime.resolveSecret(MESSAGING_SECRET_KEYS.emailReplyTo),
        ]);
        if (!apiKey || !from) {
            throw new MessagingAdapterError({
                code: 'MISSING_CREDENTIALS',
                channel: 'email',
                message: `Missing tenant secrets: ${MESSAGING_SECRET_KEYS.emailApiKey} and/or ${MESSAGING_SECRET_KEYS.emailFrom}`,
            });
        }
        return {
            apiKey,
            from,
            replyTo: replyTo ?? undefined,
        };
    }

    const [tokenId, tokenSecret, from] = await Promise.all([
        runtime.resolveSecret(MESSAGING_SECRET_KEYS.smsTokenId),
        runtime.resolveSecret(MESSAGING_SECRET_KEYS.smsTokenSecret),
        runtime.resolveSecret(MESSAGING_SECRET_KEYS.smsFrom),
    ]);
    if (!tokenId || !tokenSecret) {
        throw new MessagingAdapterError({
            code: 'MISSING_CREDENTIALS',
            channel: 'sms',
            message: `Missing tenant secrets: ${MESSAGING_SECRET_KEYS.smsTokenId} and/or ${MESSAGING_SECRET_KEYS.smsTokenSecret}`,
        });
    }
    return {
        tokenId,
        tokenSecret,
        from: from ?? undefined,
    };
}

async function defaultResolveTemplate(
    runtime: ToolExecutionRuntime,
    channel: MessageChannel,
    ref: { templateId?: string; templateKey?: string; locale?: string },
): Promise<DbTemplate | null> {
    if (channel === 'email') {
        const table = tenantSchema.emailTemplates;
        const rows = ref.templateId
            ? await runtime.tenantDb
                .select({ subject: table.subject, body: table.body })
                .from(table)
                .where(and(eq(table.id, ref.templateId), eq(table.isActive, true)))
                .limit(1)
            : await runtime.tenantDb
                .select({ subject: table.subject, body: table.body })
                .from(table)
                .where(
                    and(
                        eq(table.templateKey, ref.templateKey!),
                        eq(table.locale, ref.locale ?? 'en'),
                        eq(table.isActive, true),
                    ),
                )
                .limit(1);
        return rows[0] ?? null;
    }

    const table = tenantSchema.smsTemplates;
    const rows = ref.templateId
        ? await runtime.tenantDb
            .select({ body: table.body })
            .from(table)
            .where(and(eq(table.id, ref.templateId), eq(table.isActive, true)))
            .limit(1)
        : await runtime.tenantDb
            .select({ body: table.body })
            .from(table)
            .where(
                and(
                    eq(table.templateKey, ref.templateKey!),
                    eq(table.locale, ref.locale ?? 'en'),
                    eq(table.isActive, true),
                ),
            )
            .limit(1);
    const row = rows[0];
    if (!row) return null;
    return { body: row.body };
}

async function writeLog(
    runtime: ToolExecutionRuntime,
    deps: SendMessageDeps,
    entry: CommunicationLogEntry,
): Promise<void> {
    if (deps.writeCommunicationLog) {
        await deps.writeCommunicationLog(runtime, entry);
        return;
    }
    try {
        await runtime.tenantDb.insert(tenantSchema.communicationLogs).values({
            id: randomUUID(),
            channel: entry.channel,
            toAddress: entry.to,
            status: entry.status,
            subject: entry.subject,
            bodyPreview: entry.bodyPreview,
            providerMessageId: entry.providerMessageId ?? null,
            errorCode: entry.errorCode,
            errorMessage: entry.errorMessage,
            workflowRunId: runtime.workflowRunId,
            stepKey: runtime.stepKey,
            idempotencyKey: entry.idempotencyKey,
            metadata: entry.metadata ?? null,
            sentAt: entry.sentAt,
        });
    } catch (err) {
        // Logging failure must never crash the step; the primary send result
        // has already been determined.
        logger.error(
            {
                err: err instanceof Error ? err.message : String(err),
                tenantId: runtime.tenantId,
                workflowRunId: runtime.workflowRunId,
                stepKey: runtime.stepKey,
                alert: 'COMMUNICATION_LOG_WRITE_FAILED',
            },
            'Failed to persist communication_logs row',
        );
    }
}
