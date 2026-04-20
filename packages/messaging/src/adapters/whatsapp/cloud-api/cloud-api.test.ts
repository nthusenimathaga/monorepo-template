import test from 'node:test';
import assert from 'node:assert/strict';
import {
    buildSendTextRequest,
    buildSendTemplateRequest,
    buildSendMediaRequest,
} from './request-builder.js';
import { mapCloudApiError, mapCloudApiSuccess } from './response-mapper.js';
import type { CloudApiTenantConfig } from '../types.js';

const cfg: CloudApiTenantConfig = {
    provider: 'cloud_api',
    wabaId: 'WABA1',
    phoneNumberId: 'PNID1',
    businessToken: 'token-xyz',
    webhookVerifyToken: 'verify',
    appSecret: 'secret',
    graphApiVersion: 'v20.0',
};

test('buildSendTextRequest — Meta shape with digits-only to', () => {
    const req = buildSendTextRequest(cfg, {
        to: '+2348012345678',
        body: 'hello',
        idempotencyKey: 'idem-1',
    });
    assert.equal(req.url, 'https://graph.facebook.com/v20.0/PNID1/messages');
    assert.equal(req.headers['Authorization'], 'Bearer token-xyz');
    assert.equal(req.body['messaging_product'], 'whatsapp');
    assert.equal(req.body['to'], '2348012345678');
    assert.equal(req.body['type'], 'text');
    assert.deepEqual(req.body['text'], { body: 'hello', preview_url: false });
});

test('buildSendTemplateRequest — sorts variables numerically into body component', () => {
    const req = buildSendTemplateRequest(cfg, {
        to: '+2348012345678',
        template: {
            name: 'order_confirmed',
            languageCode: 'en_US',
            variables: { '2': 'two', '1': 'one', '10': 'ten' },
        },
    });
    const tpl = req.body['template'] as {
        name: string;
        language: { code: string };
        components: Array<{ type: string; parameters: Array<{ type: string; text: string }> }>;
    };
    assert.equal(tpl.name, 'order_confirmed');
    assert.equal(tpl.language.code, 'en_US');
    const params = tpl.components[0]!.parameters.map((p) => p.text);
    assert.deepEqual(params, ['one', 'two', 'ten']);
});

test('buildSendMediaRequest — uses media type as top-level key', () => {
    const req = buildSendMediaRequest(cfg, {
        to: '+2348012345678',
        mediaType: 'image',
        mediaUrl: 'https://cdn.example.com/a.jpg',
        caption: 'hello',
    });
    assert.equal(req.body['type'], 'image');
    assert.deepEqual(req.body['image'], {
        link: 'https://cdn.example.com/a.jpg',
        caption: 'hello',
    });
});

test('mapCloudApiError — 429 rate limit (130429) is retryable', () => {
    const err = mapCloudApiError(429, {
        error: { code: 130429, message: 'Rate limit' },
    });
    assert.equal(err.code, 'RATE_LIMITED');
    assert.equal(err.retryable, true);
});

test('mapCloudApiError — 5xx maps to UPSTREAM_5XX and is retryable', () => {
    const err = mapCloudApiError(502, { error: { code: 0, message: 'x' } });
    assert.equal(err.code, 'UPSTREAM_5XX');
    assert.equal(err.retryable, true);
});

test('mapCloudApiError — auth failures are not retryable', () => {
    const err = mapCloudApiError(401, { error: { code: 190, message: 'bad token' } });
    assert.equal(err.code, 'ACCESS_TOKEN_INVALID');
    assert.equal(err.retryable, false);
});

test('mapCloudApiSuccess — extracts wamid from messages[0].id', () => {
    const r = mapCloudApiSuccess({
        messaging_product: 'whatsapp',
        contacts: [{ input: '23480', wa_id: '23480' }],
        messages: [{ id: 'wamid.ABC' }],
    });
    assert.equal(r.providerMessageId, 'wamid.ABC');
    assert.equal(r.status, 'ACCEPTED');
});
