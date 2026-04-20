/**
 * Unit tests for the Infobip WhatsApp adapter's request builder and response
 * mapper.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    buildSendMediaRequest,
    buildSendTemplateRequest,
    buildSendTextRequest,
} from './request-builder.js';
import { mapInfobipError, mapInfobipSuccess } from './response-mapper.js';
import type { InfobipTenantConfig } from '../types.js';

const CFG: InfobipTenantConfig = {
    provider: 'infobip',
    baseUrl: 'https://xxxx.api.infobip.com',
    apiKey: 'key123',
    sender: '2348000000000',
    wabaId: 'WABA1',
    phoneNumberId: 'PNID1',
    webhookSecret: 'ws',
};

test('buildSendTextRequest — auth + url + body', () => {
    const req = buildSendTextRequest(CFG, {
        to: '+2348012345678',
        body: 'hi',
        idempotencyKey: 'idem-1',
    });
    assert.equal(req.url, 'https://xxxx.api.infobip.com/whatsapp/1/message/text');
    assert.equal(req.headers['Authorization'], 'App key123');
    assert.equal(req.body['from'], '2348000000000');
    assert.equal(req.body['to'], '2348012345678'); // '+' stripped
    assert.deepEqual(req.body['content'], { text: 'hi' });
    assert.equal(req.body['messageId'], 'idem-1');
});

test('buildSendTemplateRequest — placeholders sorted numerically', () => {
    const req = buildSendTemplateRequest(CFG, {
        to: '2348012345678',
        template: {
            name: 'order_confirmed',
            languageCode: 'en_US',
            variables: { '10': 'ten', '2': 'two', '1': 'one' },
        },
    });
    assert.equal(req.url, 'https://xxxx.api.infobip.com/whatsapp/1/message/template');
    const messages = (req.body['messages'] as Array<Record<string, unknown>>);
    const content = messages[0]!['content'] as Record<string, unknown>;
    const templateData = content['templateData'] as { body: { placeholders: string[] } };
    assert.deepEqual(templateData.body.placeholders, ['one', 'two', 'ten']);
});

test('buildSendMediaRequest — image uses image path and carries caption', () => {
    const req = buildSendMediaRequest(CFG, {
        to: '+2348012345678',
        mediaType: 'image',
        mediaUrl: 'https://cdn.example/img.png',
        caption: 'hello',
    });
    assert.equal(req.url, 'https://xxxx.api.infobip.com/whatsapp/1/message/image');
    const content = req.body['content'] as Record<string, unknown>;
    assert.equal(content['mediaUrl'], 'https://cdn.example/img.png');
    assert.equal(content['caption'], 'hello');
});

test('buildSendMediaRequest — document supports filename', () => {
    const req = buildSendMediaRequest(CFG, {
        to: '+2348012345678',
        mediaType: 'document',
        mediaUrl: 'https://cdn.example/receipt.pdf',
        filename: 'receipt.pdf',
    });
    assert.equal(req.url, 'https://xxxx.api.infobip.com/whatsapp/1/message/document');
    const content = req.body['content'] as Record<string, unknown>;
    assert.equal(content['filename'], 'receipt.pdf');
});

test('mapInfobipError — 401 → ACCESS_TOKEN_INVALID, not retryable', () => {
    const err = mapInfobipError(401, {
        requestError: { serviceException: { messageId: 'UNAUTHORIZED', text: 'bad key' } },
    });
    assert.equal(err.code, 'ACCESS_TOKEN_INVALID');
    assert.equal(err.retryable, false);
    assert.equal(err.provider, 'infobip');
});

test('mapInfobipError — 429 → RATE_LIMITED, retryable', () => {
    const err = mapInfobipError(429, {
        requestError: { serviceException: { messageId: 'TOO_MANY_REQUESTS', text: 'slow down' } },
    });
    assert.equal(err.code, 'RATE_LIMITED');
    assert.equal(err.retryable, true);
});

test('mapInfobipError — 5xx → UPSTREAM_5XX, retryable', () => {
    const err = mapInfobipError(502, null);
    assert.equal(err.code, 'UPSTREAM_5XX');
    assert.equal(err.retryable, true);
});

test('mapInfobipError — NUMBER_NOT_ON_WHATSAPP mapping', () => {
    const err = mapInfobipError(400, {
        requestError: { serviceException: { messageId: 'NUMBER_NOT_ON_WHATSAPP', text: 'no wa' } },
    });
    assert.equal(err.code, 'RECIPIENT_NOT_ON_WHATSAPP');
    assert.equal(err.retryable, false);
});

test('mapInfobipSuccess — bulk response picks first message', () => {
    const res = mapInfobipSuccess({
        messages: [
            { messageId: 'M1', status: { groupName: 'PENDING' } },
        ],
        bulkId: 'B1',
    });
    assert.equal(res.providerMessageId, 'M1');
    assert.equal(res.status, 'PENDING');
});

test('mapInfobipSuccess — single response', () => {
    const res = mapInfobipSuccess({ messageId: 'M2', status: { name: 'DELIVERED' } });
    assert.equal(res.providerMessageId, 'M2');
    assert.equal(res.status, 'DELIVERED');
});
