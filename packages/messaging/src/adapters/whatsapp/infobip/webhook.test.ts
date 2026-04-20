/**
 * Unit tests for the Infobip webhook signature verifier + normaliser.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import {
    extractRegistrationPayload,
    normaliseInfobipEvents,
    verifyInfobipSignature,
} from './webhook.js';

const SECRET = 'infobip-ws-secret';

function sign(body: string): string {
    return crypto.createHmac('sha256', SECRET).update(body).digest('hex');
}

test('verifyInfobipSignature — valid signature accepted', () => {
    const body = JSON.stringify({ results: [] });
    const sig = sign(body);
    assert.equal(verifyInfobipSignature({ webhookSecret: SECRET }, body, sig), true);
});

test('verifyInfobipSignature — sha256= prefix tolerated', () => {
    const body = JSON.stringify({ results: [] });
    const sig = `sha256=${sign(body)}`;
    assert.equal(verifyInfobipSignature({ webhookSecret: SECRET }, body, sig), true);
});

test('verifyInfobipSignature — tampered body rejected', () => {
    const body = JSON.stringify({ results: [] });
    const sig = sign(body);
    assert.equal(
        verifyInfobipSignature({ webhookSecret: SECRET }, body + 'x', sig),
        false,
    );
});

test('verifyInfobipSignature — missing header rejected', () => {
    assert.equal(verifyInfobipSignature({ webhookSecret: SECRET }, 'body', null), false);
    assert.equal(verifyInfobipSignature({ webhookSecret: SECRET }, 'body', undefined), false);
});

test('normaliseInfobipEvents — inbound message mapped to kind=message/direction=inbound', () => {
    const events = normaliseInfobipEvents({
        results: [
            {
                from: '2348012345678',
                to: '2348000000000',
                messageId: 'M-IN-1',
                message: { type: 'TEXT' },
                receivedAt: '2024-01-01T00:00:00Z',
            },
        ],
    });
    assert.equal(events.length, 1);
    assert.equal(events[0]!.kind, 'message');
    assert.equal(events[0]!.direction, 'inbound');
    assert.equal(events[0]!.wamid, 'M-IN-1');
    assert.equal(events[0]!.messageType, 'TEXT');
    assert.equal(events[0]!.provider, 'infobip');
});

test('normaliseInfobipEvents — delivery status mapped to kind=status/direction=outbound', () => {
    const events = normaliseInfobipEvents({
        results: [
            {
                messageId: 'M-OUT-1',
                from: '2348000000000',
                to: '2348012345678',
                status: { groupName: 'DELIVERED', name: 'DELIVERED_TO_HANDSET' },
                doneAt: '2024-01-01T00:00:05Z',
            },
        ],
    });
    assert.equal(events.length, 1);
    assert.equal(events[0]!.kind, 'status');
    assert.equal(events[0]!.direction, 'outbound');
    assert.equal(events[0]!.status, 'DELIVERED');
});

test('extractRegistrationPayload — FINISHED', () => {
    const reg = extractRegistrationPayload({
        status: 'FINISHED',
        wabaId: 'WABA1',
        senders: [{ phoneNumberId: 'PN1', displayPhoneNumber: '+2348000000000' }],
    });
    assert.notEqual(reg, null);
    assert.equal(reg!.status, 'FINISHED');
    assert.equal(reg!.wabaId, 'WABA1');
    assert.equal(reg!.senders?.[0]?.phoneNumberId, 'PN1');
});

test('extractRegistrationPayload — ignores message payloads', () => {
    const reg = extractRegistrationPayload({
        results: [{ messageId: 'M1', message: { type: 'TEXT' } }],
    });
    assert.equal(reg, null);
});

test('extractRegistrationPayload — FAILED carries registrationInfo', () => {
    const reg = extractRegistrationPayload({
        status: 'FAILED',
        wabaId: 'WABA2',
        registrationInfo: { reason: 'token_expired' },
    });
    assert.equal(reg!.status, 'FAILED');
    assert.deepEqual(reg!.registrationInfo, { reason: 'token_expired' });
});
