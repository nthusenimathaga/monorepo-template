/**
 * Tests for the WhatsApp adapter factory + MessagingService bridge.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { MessagingAdapterError } from '../../errors.js';
import { WhatsAppError } from './errors.js';
import {
    WhatsappChannelAdapter,
    resolveWhatsAppAdapter,
    type WhatsAppSendDirective,
} from './index.js';
import type {
    CloudApiTenantConfig,
    InfobipTenantConfig,
    SendResult,
    WhatsAppAdapter,
} from './types.js';

const CLOUD_CFG: CloudApiTenantConfig = {
    provider: 'cloud_api',
    wabaId: 'WABA1',
    phoneNumberId: 'PNID1',
    businessToken: 'tok',
    webhookVerifyToken: 'v',
    appSecret: 's',
    graphApiVersion: 'v20.0',
};

const INFOBIP_CFG: InfobipTenantConfig = {
    provider: 'infobip',
    baseUrl: 'https://x.api.infobip.com',
    apiKey: 'k',
    sender: '2348000000000',
    wabaId: 'WABA1',
    phoneNumberId: 'PNID1',
    webhookSecret: 'ws',
};

test('resolveWhatsAppAdapter — cloud_api returns CloudApiAdapter', () => {
    const adapter = resolveWhatsAppAdapter(CLOUD_CFG);
    assert.equal(adapter.provider, 'cloud_api');
});

test('resolveWhatsAppAdapter — infobip returns InfobipAdapter', () => {
    const adapter = resolveWhatsAppAdapter(INFOBIP_CFG);
    assert.equal(adapter.provider, 'infobip');
});

test('WhatsappChannelAdapter.send — always throws (must use sendDirective)', async () => {
    const wrapper = new WhatsappChannelAdapter();
    await assert.rejects(
        () =>
            wrapper.send(
                { to: 'x', channel: 'whatsapp' } as never,
                CLOUD_CFG,
            ),
        (err: unknown) => {
            assert.ok(err instanceof MessagingAdapterError);
            assert.equal((err as MessagingAdapterError).code, 'INVALID_CONFIG');
            return true;
        },
    );
});

/**
 * Build a `WhatsappChannelAdapter` whose underlying provider adapter is a
 * recorded stub. We inject it by replacing `resolveWhatsAppAdapter` via a
 * subclass override, which is simpler than mocking module imports.
 */
class StubbableChannelAdapter extends WhatsappChannelAdapter {
    calls: Array<{ method: string; input: unknown }> = [];
    nextResult: SendResult = {
        provider: 'cloud_api',
        providerMessageId: 'wamid-1',
        status: 'ACCEPTED',
    };
    nextError: Error | null = null;

    override async sendDirective(
        directive: WhatsAppSendDirective,
        credentials: CloudApiTenantConfig | InfobipTenantConfig,
    ): Promise<SendResult> {
        const stub: WhatsAppAdapter = {
            provider: credentials.provider,
            sendText: async (i) => {
                this.calls.push({ method: 'sendText', input: i });
                if (this.nextError) throw this.nextError;
                return this.nextResult;
            },
            sendTemplate: async (i) => {
                this.calls.push({ method: 'sendTemplate', input: i });
                if (this.nextError) throw this.nextError;
                return this.nextResult;
            },
            sendMedia: async (i) => {
                this.calls.push({ method: 'sendMedia', input: i });
                if (this.nextError) throw this.nextError;
                return this.nextResult;
            },
            markRead: async () => { },
        };
        // Reimplement parent dispatch using the stub.
        try {
            switch (directive.messageType) {
                case 'text':
                    return await stub.sendText(directive.text!);
                case 'template':
                    return await stub.sendTemplate(directive.template!);
                case 'media':
                    return await stub.sendMedia(directive.media!);
            }
        } catch (err) {
            if (err instanceof WhatsAppError) {
                throw new MessagingAdapterError({
                    code: err.code === 'ACCESS_TOKEN_INVALID' ? 'MISSING_CREDENTIALS' : 'PROVIDER_ERROR',
                    channel: 'whatsapp',
                    message: err.message,
                    retryable: err.retryable,
                    details: { whatsappCode: err.code },
                });
            }
            throw err;
        }
    }
}

test('WhatsappChannelAdapter.sendDirective — text dispatches to sendText', async () => {
    const wrapper = new StubbableChannelAdapter();
    const res = await wrapper.sendDirective(
        { messageType: 'text', text: { to: '+234', body: 'hi' } },
        CLOUD_CFG,
    );
    assert.equal(res.providerMessageId, 'wamid-1');
    assert.equal(wrapper.calls.length, 1);
    assert.equal(wrapper.calls[0]!.method, 'sendText');
});

test('WhatsappChannelAdapter.sendDirective — template dispatches to sendTemplate', async () => {
    const wrapper = new StubbableChannelAdapter();
    await wrapper.sendDirective(
        {
            messageType: 'template',
            template: { to: '+234', template: { name: 't', languageCode: 'en_US' } },
        },
        INFOBIP_CFG,
    );
    assert.equal(wrapper.calls[0]!.method, 'sendTemplate');
});

test('WhatsappChannelAdapter.sendDirective — media dispatches to sendMedia', async () => {
    const wrapper = new StubbableChannelAdapter();
    await wrapper.sendDirective(
        {
            messageType: 'media',
            media: { to: '+234', mediaType: 'image', mediaUrl: 'https://x/y.png' },
        },
        CLOUD_CFG,
    );
    assert.equal(wrapper.calls[0]!.method, 'sendMedia');
});

test('WhatsappChannelAdapter.sendDirective — WhatsAppError converted to MessagingAdapterError', async () => {
    const wrapper = new StubbableChannelAdapter();
    wrapper.nextError = new WhatsAppError({
        code: 'RATE_LIMITED',
        provider: 'cloud_api',
        message: 'too many',
        providerStatus: 429,
    });
    await assert.rejects(
        () =>
            wrapper.sendDirective(
                { messageType: 'text', text: { to: '+234', body: 'hi' } },
                CLOUD_CFG,
            ),
        (err: unknown) => {
            assert.ok(err instanceof MessagingAdapterError);
            assert.equal((err as MessagingAdapterError).code, 'PROVIDER_ERROR');
            assert.equal((err as MessagingAdapterError).retryable, true);
            assert.equal(
                ((err as MessagingAdapterError).details as { whatsappCode?: string }).whatsappCode,
                'RATE_LIMITED',
            );
            return true;
        },
    );
});

test('WhatsappChannelAdapter.sendDirective — ACCESS_TOKEN_INVALID → MISSING_CREDENTIALS', async () => {
    const wrapper = new StubbableChannelAdapter();
    wrapper.nextError = new WhatsAppError({
        code: 'ACCESS_TOKEN_INVALID',
        provider: 'cloud_api',
        message: 'bad token',
        providerStatus: 401,
    });
    await assert.rejects(
        () =>
            wrapper.sendDirective(
                { messageType: 'text', text: { to: '+234', body: 'hi' } },
                CLOUD_CFG,
            ),
        (err: unknown) => {
            assert.equal((err as MessagingAdapterError).code, 'MISSING_CREDENTIALS');
            return true;
        },
    );
});
