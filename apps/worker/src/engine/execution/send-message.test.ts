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
