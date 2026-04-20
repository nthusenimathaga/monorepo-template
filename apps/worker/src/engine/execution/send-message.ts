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
    WhatsappChannelAdapter,
    interpolateTemplate,
    type MessageChannel,
    type SendMessageRequest,
    type SendMessageResult,
    type TemplateVars,
    type TenantEmailCredentials,
    type TenantSmsCredentials,
    type TenantWhatsappCredentials,
    type WhatsAppSendDirective,
    type WhatsAppMediaType,
    type WhatsAppProvider,
} from '@neon-monorepo/messaging';
import type { WorkflowStep, StepExecutionResult } from '../../types/workflow.js';
import type { ToolExecutionRuntime } from '../tools/tool-registry.js';
import { logger } from '../../config/logger.js';
import {
    buildMessagingKey,
    type MessagingRateLimiter,
} from '../../utils/messaging-rate-limit.js';

/** Tenant-secret keys used by `send_message`. */
export const MESSAGING_SECRET_KEYS = {
    emailApiKey: 'messaging.email.api_key',
    emailFrom: 'messaging.email.from',
    emailReplyTo: 'messaging.email.reply_to',
    smsTokenId: 'messaging.sms.token_id',
    smsTokenSecret: 'messaging.sms.token_secret',
    smsFrom: 'messaging.sms.from',
    // WhatsApp (Phase 7). The `provider` key discriminates between Cloud API
    // and Infobip; each provider pulls its own set of secrets below.
    whatsappProvider: 'messaging.whatsapp.provider',
    // Cloud API
    whatsappCloudApiWabaId: 'messaging.whatsapp.cloud_api.waba_id',
    whatsappCloudApiPhoneNumberId: 'messaging.whatsapp.cloud_api.phone_number_id',
    whatsappCloudApiDisplayPhoneNumber: 'messaging.whatsapp.cloud_api.display_phone_number',
    whatsappCloudApiBusinessToken: 'messaging.whatsapp.cloud_api.business_token',
    whatsappCloudApiWebhookVerifyToken: 'messaging.whatsapp.cloud_api.webhook_verify_token',
    whatsappCloudApiAppSecret: 'messaging.whatsapp.cloud_api.app_secret',
    whatsappCloudApiGraphApiVersion: 'messaging.whatsapp.cloud_api.graph_api_version',
    // Infobip
    whatsappInfobipBaseUrl: 'messaging.whatsapp.infobip.base_url',
    whatsappInfobipApiKey: 'messaging.whatsapp.infobip.api_key',
    whatsappInfobipSender: 'messaging.whatsapp.infobip.sender',
    whatsappInfobipWabaId: 'messaging.whatsapp.infobip.waba_id',
    whatsappInfobipPhoneNumberId: 'messaging.whatsapp.infobip.phone_number_id',
    whatsappInfobipWebhookSecret: 'messaging.whatsapp.infobip.webhook_secret',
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
    // WhatsApp-specific (Phase 7)
    messageType?: 'text' | 'template' | 'media';
    templateName?: string;
    languageCode?: string;
    variables?: Record<string, string>;
    mediaType?: WhatsAppMediaType;
    mediaUrl?: string;
    caption?: string;
    filename?: string;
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

/**
 * WhatsApp dispatcher. Kept separate from `MessagingService` because the
 * WhatsApp adapter contract (`sendDirective`) diverges from the shared
 * email/sms adapter shape — see `packages/messaging/src/adapters/whatsapp/`.
 * Tests inject their own via `SendMessageDeps.whatsappAdapter`.
 */
const DEFAULT_WHATSAPP_ADAPTER = new WhatsappChannelAdapter();

export interface SendMessageDeps {
    service?: MessagingService;
    /** Override the WhatsApp adapter (Phase 7). */
    whatsappAdapter?: WhatsappChannelAdapter;
    /**
     * Per-tenant messaging rate limiter (Phase 8). When omitted, no
     * quota check is performed. When a send is rejected the step fails
     * with `RATE_LIMITED` (retryable) and records a `failed`
     * communication log so operators can trace blocked traffic.
     */
    rateLimiter?: MessagingRateLimiter;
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
    /** Provider discriminator. Required for whatsapp, optional elsewhere. */
    provider?: string;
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

    // --- Per-tenant rate limit (Phase 8) -----------------------------------
    if (deps.rateLimiter) {
        const check = await deps.rateLimiter.consume(buildMessagingKey(runtime.tenantId, cfg.channel));
        if (!check.allowed) {
            await writeLog(runtime, deps, {
                channel: cfg.channel,
                to,
                status: 'failed',
                subject: cfg.subject,
                bodyPreview: cfg.body?.slice(0, 160),
                errorCode: 'RATE_LIMITED',
                errorMessage: `Messaging rate limit exceeded for tenant ${runtime.tenantId} on channel ${cfg.channel}`,
                idempotencyKey,
                metadata: {
                    stage: 'rate_limit',
                    retryAfterMs: check.retryAfterMs,
                    count: check.count,
                },
            });
            return {
                success: false,
                error: {
                    code: 'RATE_LIMITED',
                    message: `Tenant ${runtime.tenantId} exceeded ${cfg.channel} messaging quota`,
                    details: { retryable: true, retryAfterMs: check.retryAfterMs },
                },
            };
        }
    }

    // --- WhatsApp (Phase 7) -------------------------------------------------
    if (cfg.channel === 'whatsapp') {
        return executeWhatsAppSend(cfg, to, vars, idempotencyKey, runtime, deps, now);
    }

    // --- Email / SMS (Phase 4) ---------------------------------------------
    const service = deps.service ?? DEFAULT_SERVICE;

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
    if (channel !== 'email' && channel !== 'sms' && channel !== 'whatsapp') {
        return {
            ok: false,
            error: {
                code: 'INVALID_SEND_MESSAGE_CONFIG',
                message: `channel must be 'email', 'sms', or 'whatsapp' (got ${String(channel)})`,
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
    const messageType = raw['messageType'];
    const variablesRaw = raw['variables'];
    const variables =
        variablesRaw && typeof variablesRaw === 'object'
            ? (variablesRaw as Record<string, string>)
            : undefined;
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
            messageType:
                messageType === 'text' || messageType === 'template' || messageType === 'media'
                    ? messageType
                    : undefined,
            templateName:
                typeof raw['templateName'] === 'string' ? (raw['templateName'] as string) : undefined,
            languageCode:
                typeof raw['languageCode'] === 'string' ? (raw['languageCode'] as string) : undefined,
            variables,
            mediaType:
                raw['mediaType'] === 'image' ||
                    raw['mediaType'] === 'document' ||
                    raw['mediaType'] === 'video' ||
                    raw['mediaType'] === 'audio'
                    ? (raw['mediaType'] as WhatsAppMediaType)
                    : undefined,
            mediaUrl: typeof raw['mediaUrl'] === 'string' ? (raw['mediaUrl'] as string) : undefined,
            caption: typeof raw['caption'] === 'string' ? (raw['caption'] as string) : undefined,
            filename: typeof raw['filename'] === 'string' ? (raw['filename'] as string) : undefined,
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
            provider: entry.provider ?? null,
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

// --- WhatsApp (Phase 7) -----------------------------------------------------

/**
 * Load tenant WhatsApp configuration from the tenant-secrets store. Returns
 * null when the tenant has not completed provisioning (either provider key
 * is absent or the provider-specific required fields are missing). The
 * caller converts `null` into a `TENANT_NOT_CONFIGURED` step error.
 */
async function loadWhatsAppTenantConfig(
    runtime: ToolExecutionRuntime,
): Promise<TenantWhatsappCredentials | null> {
    const provider = (await runtime.resolveSecret(
        MESSAGING_SECRET_KEYS.whatsappProvider,
    )) as WhatsAppProvider | null;
    if (provider !== 'cloud_api' && provider !== 'infobip') return null;

    if (provider === 'cloud_api') {
        const [wabaId, phoneNumberId, businessToken, webhookVerifyToken, appSecret, graphApiVersion] =
            await Promise.all([
                runtime.resolveSecret(MESSAGING_SECRET_KEYS.whatsappCloudApiWabaId),
                runtime.resolveSecret(MESSAGING_SECRET_KEYS.whatsappCloudApiPhoneNumberId),
                runtime.resolveSecret(MESSAGING_SECRET_KEYS.whatsappCloudApiBusinessToken),
                runtime.resolveSecret(MESSAGING_SECRET_KEYS.whatsappCloudApiWebhookVerifyToken),
                runtime.resolveSecret(MESSAGING_SECRET_KEYS.whatsappCloudApiAppSecret),
                runtime.resolveSecret(MESSAGING_SECRET_KEYS.whatsappCloudApiGraphApiVersion),
            ]);
        if (!wabaId || !phoneNumberId || !businessToken || !webhookVerifyToken || !appSecret) {
            return null;
        }
        return {
            provider: 'cloud_api',
            wabaId,
            phoneNumberId,
            businessToken,
            webhookVerifyToken,
            appSecret,
            graphApiVersion: graphApiVersion ?? 'v20.0',
        };
    }

    const [baseUrl, apiKey, sender, webhookSecret] = await Promise.all([
        runtime.resolveSecret(MESSAGING_SECRET_KEYS.whatsappInfobipBaseUrl),
        runtime.resolveSecret(MESSAGING_SECRET_KEYS.whatsappInfobipApiKey),
        runtime.resolveSecret(MESSAGING_SECRET_KEYS.whatsappInfobipSender),
        runtime.resolveSecret(MESSAGING_SECRET_KEYS.whatsappInfobipWebhookSecret),
    ]);
    if (!baseUrl || !apiKey || !sender || !webhookSecret) return null;
    return {
        provider: 'infobip',
        baseUrl,
        apiKey,
        sender,
        webhookSecret,
    };
}

function buildDirective(
    cfg: SendMessageConfig,
    to: string,
    vars: TemplateVars,
    idempotencyKey: string,
): WhatsAppSendDirective {
    const messageType = cfg.messageType ?? 'text';

    if (messageType === 'text') {
        const body = cfg.body ? interpolateTemplate(cfg.body, vars) : '';
        return {
            messageType: 'text',
            text: { to, body, idempotencyKey },
        };
    }

    if (messageType === 'template') {
        const interpolatedVars: Record<string, string> = {};
        if (cfg.variables) {
            for (const [k, v] of Object.entries(cfg.variables)) {
                interpolatedVars[k] = interpolateTemplate(v, vars);
            }
        }
        return {
            messageType: 'template',
            template: {
                to,
                idempotencyKey,
                template: {
                    name: cfg.templateName!,
                    languageCode: cfg.languageCode!,
                    variables: interpolatedVars,
                },
            },
        };
    }

    // media
    return {
        messageType: 'media',
        media: {
            to,
            idempotencyKey,
            mediaType: cfg.mediaType!,
            mediaUrl: interpolateTemplate(cfg.mediaUrl!, vars),
            caption: cfg.caption ? interpolateTemplate(cfg.caption, vars) : undefined,
            filename: cfg.filename,
        },
    };
}

async function executeWhatsAppSend(
    cfg: SendMessageConfig,
    to: string,
    vars: TemplateVars,
    idempotencyKey: string,
    runtime: ToolExecutionRuntime,
    deps: SendMessageDeps,
    now: () => Date,
): Promise<StepExecutionResult> {
    // Validate required fields per messageType. The authoring-time Zod
    // schema in workflow-contracts enforces this already, but the runtime
    // also checks because step.config can come from older drafts or test
    // fixtures bypassing the authoring layer.
    const messageType = cfg.messageType ?? 'text';
    if (messageType === 'text' && !cfg.body) {
        return failWhatsapp(runtime, deps, cfg, to, idempotencyKey, 'INVALID_SEND_MESSAGE_CONFIG', 'body is required for text messages');
    }
    if (messageType === 'template' && (!cfg.templateName || !cfg.languageCode)) {
        return failWhatsapp(runtime, deps, cfg, to, idempotencyKey, 'INVALID_SEND_MESSAGE_CONFIG', 'templateName + languageCode are required for template messages');
    }
    if (messageType === 'media' && (!cfg.mediaType || !cfg.mediaUrl)) {
        return failWhatsapp(runtime, deps, cfg, to, idempotencyKey, 'INVALID_SEND_MESSAGE_CONFIG', 'mediaType + mediaUrl are required for media messages');
    }

    const credentials = await loadWhatsAppTenantConfig(runtime);
    if (!credentials) {
        return failWhatsapp(
            runtime,
            deps,
            cfg,
            to,
            idempotencyKey,
            'TENANT_NOT_CONFIGURED',
            'WhatsApp is not configured for this tenant',
        );
    }

    const adapter = deps.whatsappAdapter ?? DEFAULT_WHATSAPP_ADAPTER;
    const directive = buildDirective(cfg, to, vars, idempotencyKey);

    try {
        const result = await adapter.sendDirective(directive, credentials);

        await writeLog(runtime, deps, {
            channel: 'whatsapp',
            provider: credentials.provider,
            to,
            status: 'sent',
            bodyPreview:
                directive.messageType === 'text'
                    ? directive.text?.body?.slice(0, 160)
                    : directive.messageType === 'template'
                        ? `template:${directive.template?.template.name}`
                        : `media:${directive.media?.mediaType}`,
            providerMessageId: result.providerMessageId,
            idempotencyKey,
            sentAt: now(),
            metadata: {
                provider: credentials.provider,
                messageType,
                rawResponse: result.rawResponse,
            },
        });

        return {
            success: true,
            output: {
                channel: 'whatsapp',
                provider: credentials.provider,
                to,
                providerMessageId: result.providerMessageId,
                status: 'sent' as const,
            },
        };
    } catch (err) {
        const messagingErr =
            err instanceof MessagingAdapterError
                ? err
                : new MessagingAdapterError({
                    code: 'PROVIDER_ERROR',
                    channel: 'whatsapp',
                    message: err instanceof Error ? err.message : 'Unknown WhatsApp error',
                });

        await writeLog(runtime, deps, {
            channel: 'whatsapp',
            provider: credentials.provider,
            to,
            status: 'failed',
            errorCode: messagingErr.code,
            errorMessage: messagingErr.message,
            idempotencyKey,
            metadata: {
                provider: credentials.provider,
                messageType,
                retryable: messagingErr.retryable,
                providerStatus: messagingErr.providerStatus,
                whatsappCode: (messagingErr.details as { whatsappCode?: string } | undefined)?.whatsappCode,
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
                    provider: credentials.provider,
                    ...(messagingErr.details ?? {}),
                },
            },
        };
    }
}

async function failWhatsapp(
    runtime: ToolExecutionRuntime,
    deps: SendMessageDeps,
    cfg: SendMessageConfig,
    to: string,
    idempotencyKey: string,
    code: string,
    message: string,
): Promise<StepExecutionResult> {
    await writeLog(runtime, deps, {
        channel: 'whatsapp',
        to,
        status: 'failed',
        errorCode: code,
        errorMessage: message,
        idempotencyKey,
        metadata: { stage: 'prepare', messageType: cfg.messageType },
    });
    return { success: false, error: { code, message } };
}
