import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
    verifyChallenge,
    verifySignature,
    normaliseCloudApiEvents,
} from './webhook.js';

test('verifyChallenge — echoes challenge when mode + token match', () => {
    const out = verifyChallenge(
        { webhookVerifyToken: 'shared-token' },
        { mode: 'subscribe', token: 'shared-token', challenge: '123abc' },
    );
    assert.equal(out, '123abc');
});

test('verifyChallenge — returns null on token mismatch', () => {
    const out = verifyChallenge(
        { webhookVerifyToken: 'shared-token' },
        { mode: 'subscribe', token: 'wrong', challenge: '123' },
    );
    assert.equal(out, null);
});

test('verifyChallenge — returns null when mode is not subscribe', () => {
    const out = verifyChallenge(
        { webhookVerifyToken: 'shared-token' },
        { mode: 'unsubscribe', token: 'shared-token', challenge: '123' },
    );
    assert.equal(out, null);
});

test('verifySignature — accepts valid HMAC over rawBody', () => {
    const appSecret = 'app-secret';
    const rawBody = '{"foo":"bar"}';
    const sig = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
    assert.equal(verifySignature({ appSecret }, rawBody, sig), true);
});

test('verifySignature — rejects tampered body', () => {
    const appSecret = 'app-secret';
    const sig =
        'sha256=' +
        crypto.createHmac('sha256', appSecret).update('{"foo":"bar"}').digest('hex');
    assert.equal(verifySignature({ appSecret }, '{"foo":"tampered"}', sig), false);
});

test('normaliseCloudApiEvents — extracts inbound message', () => {
    const payload = {
        object: 'whatsapp_business_account',
        entry: [
            {
                id: 'WABA1',
                changes: [
                    {
                        value: {
                            messaging_product: 'whatsapp',
                            metadata: { display_phone_number: '234', phone_number_id: 'PNID1' },
                            contacts: [{ wa_id: '23480' }],
                            messages: [
                                {
                                    from: '23480',
                                    id: 'wamid.INB1',
                                    timestamp: '1700000000',
                                    type: 'text',
                                    text: { body: 'hi' },
                                },
                            ],
                        },
                        field: 'messages',
                    },
                ],
            },
        ],
    };
    const events = normaliseCloudApiEvents(payload);
    assert.equal(events.length, 1);
    const evt = events[0]!;
    assert.equal(evt.wamid, 'wamid.INB1');
    assert.equal(evt.kind, 'message');
    assert.equal(evt.direction, 'inbound');
    assert.equal(evt.phoneNumberId, 'PNID1');
});

test('normaliseCloudApiEvents — extracts outbound status update', () => {
    const payload = {
        object: 'whatsapp_business_account',
        entry: [
            {
                id: 'WABA1',
                changes: [
                    {
                        value: {
                            metadata: { phone_number_id: 'PNID1' },
                            statuses: [
                                {
                                    id: 'wamid.OUT1',
                                    status: 'delivered',
                                    timestamp: '1700000001',
                                    recipient_id: '23480',
                                },
                            ],
                        },
                        field: 'messages',
                    },
                ],
            },
        ],
    };
    const events = normaliseCloudApiEvents(payload);
    assert.equal(events.length, 1);
    assert.equal(events[0]!.kind, 'status');
    assert.equal(events[0]!.status, 'delivered');
    assert.equal(events[0]!.wamid, 'wamid.OUT1');
});
