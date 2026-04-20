/**
 * Unit tests for the `send_message` worker step handler (Phase 4).
 *
 * Covers:
 *   - email + sms routing to the correct adapter
 *   - template interpolation with context-injected vars
 *   - tenant secret lookup (happy + missing credentials paths)
 *   - template XOR body enforcement surfaces as INVALID_CONFIG
 *   - provider error → writes failed communication_logs row
 *   - success → writes sent communication_logs row
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    MessagingService,
    MessagingAdapterError,
    type MessagingAdapter,
    type TenantEmailCredentials,
    type TenantSmsCredentials,
} from '@neon-monorepo/messaging';

import { executeSendMessageStep, MESSAGING_SECRET_KEYS, type CommunicationLogEntry } from './send-message.js';
import type { ToolExecutionRuntime } from '../tools/tool-registry.js';
import type { WorkflowStep } from '../../types/workflow.js';
import { InMemoryMessagingRateLimiter } from '../../utils/messaging-rate-limit.js';

function createEmailAdapter(response = { providerMessageId: 're_sent' }) {
    const calls: Array<{ input: unknown; credentials: TenantEmailCredentials }> = [];
    const adapter: MessagingAdapter<TenantEmailCredentials> = {
        channel: 'email',
        async send(input, credentials) {
            calls.push({ input, credentials });
            return response;
        },
    };
    return { adapter, calls };
}

function createSmsAdapter(response = { providerMessageId: 'sm_sent' }) {
    const calls: Array<{ input: unknown; credentials: TenantSmsCredentials }> = [];
    const adapter: MessagingAdapter<TenantSmsCredentials> = {
        channel: 'sms',
        async send(input, credentials) {
            calls.push({ input, credentials });
            return response;
        },
    };
    return { adapter, calls };
}

function createRuntime(secrets: Record<string, string>): {
    runtime: ToolExecutionRuntime;
    logEntries: CommunicationLogEntry[];
} {
    const logEntries: CommunicationLogEntry[] = [];
    const runtime = {
        tenantId: 't_1',
        workflowRunId: 'run_1',
        workflowId: 'wf_1',
        stepKey: 'step_send',
        stepType: 'send_message',
        context: {},
        allowedOutboundDomains: [],
        aiAgentPolicy: {} as never,
        tenantDb: {} as never,
        enqueueMessages: async () => ({ successful: 0, failed: 0 }),
        resolveSecret: async (key: string) => secrets[key] ?? null,
    } satisfies ToolExecutionRuntime;
    return { runtime, logEntries };
}

const EMAIL_SECRETS: Record<string, string> = {
    [MESSAGING_SECRET_KEYS.emailApiKey]: 'sk_tenant',
    [MESSAGING_SECRET_KEYS.emailFrom]: 'sender@tenant.test',
};

const SMS_SECRETS: Record<string, string> = {
    [MESSAGING_SECRET_KEYS.smsTokenId]: 'tok',
    [MESSAGING_SECRET_KEYS.smsTokenSecret]: 'sec',
};

function sendMessageStep(config: Record<string, unknown>): WorkflowStep {
    return {
        id: 'send_hello',
        type: 'send_message',
        name: 'Send hello',
        config,
    };
}

test('send_message — email routes to email adapter with interpolated subject/body', async () => {
    const { adapter, calls } = createEmailAdapter();
    const service = new MessagingService({ email: adapter });
    const { runtime, logEntries } = createRuntime(EMAIL_SECRETS);

    const result = await executeSendMessageStep(
        sendMessageStep({
            channel: 'email',
            to: 'alice@example.com',
            subject: 'Hi {{name}}',
            body: 'Welcome, {{name}}!',
            vars: { name: 'Alice' },
        }),
        {},
        runtime,
        {
            service,
            writeCommunicationLog: async (_r, entry) => {
                logEntries.push(entry);
            },
        },
    );

    assert.equal(result.success, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.credentials.apiKey, 'sk_tenant');
    assert.equal(calls[0]!.credentials.from, 'sender@tenant.test');
    assert.equal(logEntries.length, 1);
    assert.equal(logEntries[0]!.status, 'sent');
    assert.equal(logEntries[0]!.channel, 'email');
    assert.equal(logEntries[0]!.providerMessageId, 're_sent');
});

test('send_message — sms routes to sms adapter, no subject required', async () => {
    const { adapter, calls } = createSmsAdapter();
    const service = new MessagingService({ sms: adapter });
    const { runtime, logEntries } = createRuntime(SMS_SECRETS);

    const result = await executeSendMessageStep(
        sendMessageStep({
            channel: 'sms',
            to: '+15551234567',
            body: 'Your code: {{code}}',
            vars: { code: 1234 },
        }),
        {},
        runtime,
        {
            service,
            writeCommunicationLog: async (_r, entry) => {
                logEntries.push(entry);
            },
        },
    );

    assert.equal(result.success, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.credentials.tokenId, 'tok');
    assert.equal(logEntries[0]!.status, 'sent');
    assert.equal(logEntries[0]!.channel, 'sms');
});

test('send_message — interpolates recipient from workflow context', async () => {
    const { adapter, calls } = createEmailAdapter();
    const service = new MessagingService({ email: adapter });
    const { runtime } = createRuntime(EMAIL_SECRETS);

    const result = await executeSendMessageStep(
        sendMessageStep({
            channel: 'email',
            to: '{{trigger.email}}',
            subject: 'Hello {{trigger.name}}',
            body: 'Hi',
            vars: {},
        }),
        {
            trigger: { email: 'dyn@example.com', name: 'Bob' },
        },
        runtime,
        {
            service,
            writeCommunicationLog: async () => { },
        },
    );

    assert.equal(result.success, true);
    const sent = calls[0]!.input as { to: string; rendered: { subject?: string } };
    assert.equal(sent.to, 'dyn@example.com');
    assert.equal(sent.rendered.subject, 'Hello Bob');
});

test('send_message — fails with INVALID_RECIPIENT when context missing `to` variable', async () => {
    const { adapter } = createEmailAdapter();
    const service = new MessagingService({ email: adapter });
    const { runtime } = createRuntime(EMAIL_SECRETS);

    const result = await executeSendMessageStep(
        sendMessageStep({
            channel: 'email',
            to: '{{trigger.email}}',
            subject: 'x',
            body: 'y',
        }),
        {},
        runtime,
        { service, writeCommunicationLog: async () => { } },
    );

    assert.equal(result.success, false);
    assert.equal(result.error?.code, 'INVALID_RECIPIENT');
});

test('send_message — missing tenant credentials fails with MISSING_CREDENTIALS and writes failed log', async () => {
    const { adapter } = createEmailAdapter();
    const service = new MessagingService({ email: adapter });
    const { runtime, logEntries } = createRuntime({});

    const result = await executeSendMessageStep(
        sendMessageStep({
            channel: 'email',
            to: 'a@b.co',
            subject: 'x',
            body: 'y',
        }),
        {},
        runtime,
        {
            service,
            writeCommunicationLog: async (_r, entry) => {
                logEntries.push(entry);
            },
        },
    );

    assert.equal(result.success, false);
    assert.equal(result.error?.code, 'MISSING_CREDENTIALS');
    assert.equal(logEntries.length, 1);
    assert.equal(logEntries[0]!.status, 'failed');
    assert.equal(logEntries[0]!.errorCode, 'MISSING_CREDENTIALS');
});

test('send_message — provider error writes failed log and marks result unsuccessful', async () => {
    const failing: MessagingAdapter<TenantEmailCredentials> = {
        channel: 'email',
        async send() {
            throw new MessagingAdapterError({
                code: 'PROVIDER_ERROR',
                channel: 'email',
                message: 'Upstream 500',
                retryable: true,
                providerStatus: 503,
            });
        },
    };
    const service = new MessagingService({ email: failing });
    const { runtime, logEntries } = createRuntime(EMAIL_SECRETS);

    const result = await executeSendMessageStep(
        sendMessageStep({
            channel: 'email',
            to: 'a@b.co',
            subject: 's',
            body: 'b',
        }),
        {},
        runtime,
        {
            service,
            writeCommunicationLog: async (_r, entry) => {
                logEntries.push(entry);
            },
        },
    );

    assert.equal(result.success, false);
    assert.equal(result.error?.code, 'PROVIDER_ERROR');
    assert.equal((result.error?.details as Record<string, unknown>)['retryable'], true);
    assert.equal(logEntries[0]!.status, 'failed');
    assert.equal(logEntries[0]!.errorCode, 'PROVIDER_ERROR');
});

test('send_message — template resolution returns TEMPLATE_NOT_FOUND when missing', async () => {
    const { adapter } = createEmailAdapter();
    const service = new MessagingService({ email: adapter });
    const { runtime, logEntries } = createRuntime(EMAIL_SECRETS);

    const result = await executeSendMessageStep(
        sendMessageStep({
            channel: 'email',
            to: 'a@b.co',
            templateKey: 'welcome',
            locale: 'en',
        }),
        {},
        runtime,
        {
            service,
            resolveTemplate: async () => null,
            writeCommunicationLog: async (_r, entry) => {
                logEntries.push(entry);
            },
        },
    );

    assert.equal(result.success, false);
    assert.equal(result.error?.code, 'TEMPLATE_NOT_FOUND');
});

test('send_message — uses resolved template body + interpolates vars', async () => {
    const { adapter, calls } = createEmailAdapter();
    const service = new MessagingService({ email: adapter });
    const { runtime } = createRuntime(EMAIL_SECRETS);

    const result = await executeSendMessageStep(
        sendMessageStep({
            channel: 'email',
            to: 'a@b.co',
            templateKey: 'welcome',
            vars: { name: 'Carol' },
        }),
        {},
        runtime,
        {
            service,
            resolveTemplate: async () => ({ subject: 'Welcome {{name}}', body: 'Hello {{name}}!' }),
            writeCommunicationLog: async () => { },
        },
    );

    assert.equal(result.success, true);
    const sent = calls[0]!.input as { rendered: { subject: string; body: string } };
    assert.equal(sent.rendered.subject, 'Welcome Carol');
    assert.equal(sent.rendered.body, 'Hello Carol!');
});

test('send_message — uses deterministic default idempotency key when caller omits one', async () => {
    const { adapter, calls } = createSmsAdapter();
    const service = new MessagingService({ sms: adapter });
    const { runtime } = createRuntime(SMS_SECRETS);

    await executeSendMessageStep(
        sendMessageStep({ channel: 'sms', to: '+1', body: 'hi' }),
        {},
        runtime,
        { service, writeCommunicationLog: async () => { } },
    );

    const sent = calls[0]!.input as { idempotencyKey?: string };
    assert.equal(sent.idempotencyKey, 'run_1:step_send:send_hello');
});

test('send_message — rejects invalid channel at config parse', async () => {
    const { adapter } = createEmailAdapter();
    const service = new MessagingService({ email: adapter });
    const { runtime } = createRuntime(EMAIL_SECRETS);

    const result = await executeSendMessageStep(
        sendMessageStep({ channel: 'carrier-pigeon', to: 'x', body: 'y' } as unknown as Record<string, unknown>),
        {},
        runtime,
        { service, writeCommunicationLog: async () => { } },
    );

    assert.equal(result.success, false);
    assert.equal(result.error?.code, 'INVALID_SEND_MESSAGE_CONFIG');
});

// --- WhatsApp (Phase 7) -----------------------------------------------------

import type { WhatsappChannelAdapter, WhatsAppSendDirective, TenantWhatsappCredentials, SendResult } from '@neon-monorepo/messaging';

const CLOUD_API_SECRETS: Record<string, string> = {
    [MESSAGING_SECRET_KEYS.whatsappProvider]: 'cloud_api',
    [MESSAGING_SECRET_KEYS.whatsappCloudApiWabaId]: 'WABA1',
    [MESSAGING_SECRET_KEYS.whatsappCloudApiPhoneNumberId]: 'PNID1',
    [MESSAGING_SECRET_KEYS.whatsappCloudApiBusinessToken]: 'bus-token',
    [MESSAGING_SECRET_KEYS.whatsappCloudApiWebhookVerifyToken]: 'verify',
    [MESSAGING_SECRET_KEYS.whatsappCloudApiAppSecret]: 'app-secret',
    [MESSAGING_SECRET_KEYS.whatsappCloudApiGraphApiVersion]: 'v20.0',
};

function createStubWhatsappAdapter(
    response: SendResult = {
        provider: 'cloud_api',
        providerMessageId: 'wamid.XYZ',
        status: 'ACCEPTED',
    },
): {
    adapter: WhatsappChannelAdapter;
    calls: Array<{ directive: WhatsAppSendDirective; credentials: TenantWhatsappCredentials }>;
} {
    const calls: Array<{ directive: WhatsAppSendDirective; credentials: TenantWhatsappCredentials }> = [];
    // Structural stub — the worker only calls `sendDirective`.
    const adapter = {
        channel: 'whatsapp' as const,
        async send() {
            throw new Error('not used');
        },
        async sendDirective(directive: WhatsAppSendDirective, credentials: TenantWhatsappCredentials) {
            calls.push({ directive, credentials });
            return response;
        },
    } as unknown as WhatsappChannelAdapter;
    return { adapter, calls };
}

test('send_message — whatsapp text routes to WhatsappChannelAdapter with cloud_api credentials', async () => {
    const { adapter, calls } = createStubWhatsappAdapter();
    const { runtime, logEntries } = createRuntime(CLOUD_API_SECRETS);

    const result = await executeSendMessageStep(
        sendMessageStep({
            channel: 'whatsapp',
            to: '+2348012345678',
            messageType: 'text',
            body: 'hello {{name}}',
            vars: { name: 'Alice' },
        }),
        {},
        runtime,
        {
            whatsappAdapter: adapter,
            writeCommunicationLog: async (_r, entry) => {
                logEntries.push(entry);
            },
        },
    );

    assert.equal(result.success, true);
    assert.equal(calls.length, 1);
    const dir = calls[0]!.directive;
    assert.equal(dir.messageType, 'text');
    assert.equal(dir.text?.body, 'hello Alice');
    assert.equal(calls[0]!.credentials.provider, 'cloud_api');
    assert.equal(logEntries.length, 1);
    assert.equal(logEntries[0]!.status, 'sent');
    assert.equal(logEntries[0]!.provider, 'cloud_api');
    assert.equal(logEntries[0]!.providerMessageId, 'wamid.XYZ');
});

test('send_message — whatsapp template interpolates variables and forwards template ref', async () => {
    const { adapter, calls } = createStubWhatsappAdapter();
    const { runtime } = createRuntime(CLOUD_API_SECRETS);

    await executeSendMessageStep(
        sendMessageStep({
            channel: 'whatsapp',
            to: '+2348012345678',
            messageType: 'template',
            templateName: 'order_confirmed',
            languageCode: 'en_US',
            variables: { '1': '{{order.id}}', '2': 'Alice' },
            vars: {},
        }),
        { order: { id: 'ORD-99' } },
        runtime,
        {
            whatsappAdapter: adapter,
            writeCommunicationLog: async () => { },
        },
    );

    assert.equal(calls.length, 1);
    const dir = calls[0]!.directive;
    assert.equal(dir.messageType, 'template');
    assert.equal(dir.template?.template.name, 'order_confirmed');
    assert.equal(dir.template?.template.variables?.['1'], 'ORD-99');
    assert.equal(dir.template?.template.variables?.['2'], 'Alice');
});

test('send_message — whatsapp returns TENANT_NOT_CONFIGURED when provider secret missing', async () => {
    const { adapter } = createStubWhatsappAdapter();
    // No whatsapp secrets configured.
    const { runtime, logEntries } = createRuntime({});

    const result = await executeSendMessageStep(
        sendMessageStep({
            channel: 'whatsapp',
            to: '+2348012345678',
            messageType: 'text',
            body: 'hi',
        }),
        {},
        runtime,
        {
            whatsappAdapter: adapter,
            writeCommunicationLog: async (_r, entry) => {
                logEntries.push(entry);
            },
        },
    );

    assert.equal(result.success, false);
    assert.equal(result.error?.code, 'TENANT_NOT_CONFIGURED');
    assert.equal(logEntries[0]!.status, 'failed');
});

test('send_message — whatsapp adapter error surfaces retryable on the step result', async () => {
    const failing: WhatsappChannelAdapter = {
        channel: 'whatsapp',
        async send() {
            throw new Error('not used');
        },
        async sendDirective() {
            throw new MessagingAdapterError({
                code: 'PROVIDER_ERROR',
                channel: 'whatsapp',
                message: 'rate limited',
                retryable: true,
                providerStatus: 429,
                details: { whatsappCode: 'RATE_LIMITED' },
            });
        },
    } as unknown as WhatsappChannelAdapter;

    const { runtime, logEntries } = createRuntime(CLOUD_API_SECRETS);

    const result = await executeSendMessageStep(
        sendMessageStep({
            channel: 'whatsapp',
            to: '+2348012345678',
            messageType: 'text',
            body: 'hi',
        }),
        {},
        runtime,
        {
            whatsappAdapter: failing,
            writeCommunicationLog: async (_r, entry) => {
                logEntries.push(entry);
            },
        },
    );

    assert.equal(result.success, false);
    assert.equal(result.error?.code, 'PROVIDER_ERROR');
    assert.equal((result.error?.details as { retryable?: boolean })?.retryable, true);
    assert.equal(logEntries[0]!.status, 'failed');
    assert.equal(logEntries[0]!.errorCode, 'PROVIDER_ERROR');
});

// --- Phase 8: rate limiter -------------------------------------------------

test('send_message — rate limiter blocks the second call within the window', async () => {
    const { adapter, calls } = createEmailAdapter();
    const service = new MessagingService({ email: adapter });
    const rateLimiter = new InMemoryMessagingRateLimiter({ limit: 1, windowMs: 60_000 });

    const { runtime, logEntries } = createRuntime(EMAIL_SECRETS);
    const common = {
        service,
        rateLimiter,
        writeCommunicationLog: async (_r: ToolExecutionRuntime, entry: CommunicationLogEntry) => {
            logEntries.push(entry);
        },
    };

    const first = await executeSendMessageStep(
        sendMessageStep({ channel: 'email', to: 'a@example.com', subject: 's', body: 'b' }),
        {},
        runtime,
        common,
    );
    assert.equal(first.success, true);
    assert.equal(calls.length, 1);

    const second = await executeSendMessageStep(
        sendMessageStep({ channel: 'email', to: 'a@example.com', subject: 's', body: 'b' }),
        {},
        runtime,
        common,
    );

    assert.equal(second.success, false);
    assert.equal(second.error?.code, 'RATE_LIMITED');
    assert.equal((second.error?.details as { retryable?: boolean })?.retryable, true);
    // adapter was NOT called a second time — quota blocked before send.
    assert.equal(calls.length, 1);
    // A failed communication_logs row was written for the blocked attempt.
    const failed = logEntries.find((e) => e.status === 'failed');
    assert.ok(failed, 'expected a failed communication log for the blocked send');
    assert.equal(failed!.errorCode, 'RATE_LIMITED');
    assert.ok(
        (failed!.metadata as { retryAfterMs?: number } | undefined)?.retryAfterMs != null,
        'expected retryAfterMs metadata',
    );
});

test('send_message — rate limiter scopes quota per tenant+channel', async () => {
    const { adapter: emailAdapter, calls: emailCalls } = createEmailAdapter();
    const { adapter: smsAdapter, calls: smsCalls } = createSmsAdapter();
    const service = new MessagingService({ email: emailAdapter, sms: smsAdapter });
    const rateLimiter = new InMemoryMessagingRateLimiter({ limit: 1, windowMs: 60_000 });
    const { runtime: emailRuntime } = createRuntime({ ...EMAIL_SECRETS, ...SMS_SECRETS });

    const common = {
        service,
        rateLimiter,
        writeCommunicationLog: async () => { },
    };

    const e1 = await executeSendMessageStep(
        sendMessageStep({ channel: 'email', to: 'a@example.com', subject: 's', body: 'b' }),
        {},
        emailRuntime,
        common,
    );
    const s1 = await executeSendMessageStep(
        sendMessageStep({ channel: 'sms', to: '+15551234567', body: 'b' }),
        {},
        emailRuntime,
        common,
    );
    // Both succeed — separate channel buckets.
    assert.equal(e1.success, true);
    assert.equal(s1.success, true);
    assert.equal(emailCalls.length, 1);
    assert.equal(smsCalls.length, 1);

    const e2 = await executeSendMessageStep(
        sendMessageStep({ channel: 'email', to: 'a@example.com', subject: 's', body: 'b' }),
        {},
        emailRuntime,
        common,
    );
    assert.equal(e2.success, false);
    assert.equal(e2.error?.code, 'RATE_LIMITED');
});


