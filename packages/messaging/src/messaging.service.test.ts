import test from 'node:test';
import assert from 'node:assert/strict';
import { MessagingService } from './messaging.service.js';
import { MessagingAdapterError } from './errors.js';
import type {
    MessagingAdapter,
    MessagingSendInput,
    MessagingSendOutput,
    TenantEmailCredentials,
    TenantSmsCredentials,
} from './types.js';

function createRecordingAdapter<T>(
    channel: 'email' | 'sms',
    response: MessagingSendOutput = { providerMessageId: 'msg_1' },
): MessagingAdapter<T> & { calls: Array<{ input: MessagingSendInput; credentials: T }> } {
    const calls: Array<{ input: MessagingSendInput; credentials: T }> = [];
    return {
        channel,
        calls,
        async send(input, credentials) {
            calls.push({ input, credentials });
            return response;
        },
    } as never;
}

function createFailingAdapter<T>(
    channel: 'email' | 'sms',
    err: MessagingAdapterError,
): MessagingAdapter<T> {
    return {
        channel,
        async send() {
            throw err;
        },
    };
}

const emailCreds: TenantEmailCredentials = {
    apiKey: 'secret',
    from: 'support@tenant.test',
};

const smsCreds: TenantSmsCredentials = {
    tokenId: 'tok',
    tokenSecret: 'sec',
};

test('MessagingService — routes email to the email adapter and interpolates vars', async () => {
    const emailAdapter = createRecordingAdapter<TenantEmailCredentials>('email');
    const service = new MessagingService({ email: emailAdapter });

    const result = await service.send({
        channel: 'email',
        to: 'alice@example.com',
        subject: 'Hi {{name}}',
        body: 'Welcome {{name}}!',
        vars: { name: 'Alice' },
        credentials: emailCreds,
    });

    assert.equal(emailAdapter.calls.length, 1);
    const call = emailAdapter.calls[0]!;
    assert.equal(call.input.rendered.subject, 'Hi Alice');
    assert.equal(call.input.rendered.body, 'Welcome Alice!');
    assert.equal(result.providerMessageId, 'msg_1');
    assert.equal(result.channel, 'email');
});

test('MessagingService — routes sms to the sms adapter', async () => {
    const smsAdapter = createRecordingAdapter<TenantSmsCredentials>('sms', {
        providerMessageId: 'sm_99',
    });
    const service = new MessagingService({ sms: smsAdapter });

    const result = await service.send({
        channel: 'sms',
        to: '+15551234567',
        body: 'Your code is {{code}}',
        vars: { code: 1234 },
        credentials: smsCreds,
    });

    assert.equal(smsAdapter.calls.length, 1);
    assert.equal(smsAdapter.calls[0]!.input.rendered.body, 'Your code is 1234');
    assert.equal(result.providerMessageId, 'sm_99');
});

test('MessagingService — rejects when neither body nor template provided', async () => {
    const service = new MessagingService({
        email: createRecordingAdapter<TenantEmailCredentials>('email'),
    });
    await assert.rejects(
        () =>
            service.send({
                channel: 'email',
                to: 'a@b.co',
                subject: 'x',
                credentials: emailCreds,
            }),
        (err: unknown) =>
            err instanceof MessagingAdapterError && err.code === 'INVALID_CONFIG',
    );
});

test('MessagingService — rejects when both body and template provided (XOR)', async () => {
    const service = new MessagingService({
        email: createRecordingAdapter<TenantEmailCredentials>('email'),
    });
    await assert.rejects(
        () =>
            service.send({
                channel: 'email',
                to: 'a@b.co',
                subject: 's',
                body: 'b',
                template: { body: 'tpl' },
                credentials: emailCreds,
            }),
        (err: unknown) =>
            err instanceof MessagingAdapterError && err.code === 'INVALID_CONFIG',
    );
});

test('MessagingService — rejects email send without subject', async () => {
    const service = new MessagingService({
        email: createRecordingAdapter<TenantEmailCredentials>('email'),
    });
    await assert.rejects(
        () =>
            service.send({
                channel: 'email',
                to: 'a@b.co',
                body: 'body',
                credentials: emailCreds,
            }),
        (err: unknown) =>
            err instanceof MessagingAdapterError && err.code === 'INVALID_CONFIG',
    );
});

test('MessagingService — missing template variable bubbles up as TEMPLATE_ERROR', async () => {
    const service = new MessagingService({
        sms: createRecordingAdapter<TenantSmsCredentials>('sms'),
    });
    await assert.rejects(
        () =>
            service.send({
                channel: 'sms',
                to: '+1',
                body: 'Hello {{name}}',
                credentials: smsCreds,
            }),
        (err: unknown) => {
            if (!(err instanceof MessagingAdapterError)) return false;
            assert.equal(err.code, 'TEMPLATE_ERROR');
            assert.deepEqual(err.details?.['missingVars'], ['name']);
            return true;
        },
    );
});

test('MessagingService — fails with INVALID_CONFIG when channel adapter missing', async () => {
    const service = new MessagingService({});
    await assert.rejects(
        () =>
            service.send({
                channel: 'sms',
                to: '+1',
                body: 'x',
                credentials: smsCreds,
            }),
        (err: unknown) =>
            err instanceof MessagingAdapterError &&
            err.code === 'INVALID_CONFIG' &&
            err.channel === 'sms',
    );
});

test('MessagingService — propagates MISSING_CREDENTIALS from adapter', async () => {
    const failing = createFailingAdapter<TenantEmailCredentials>(
        'email',
        new MessagingAdapterError({
            code: 'MISSING_CREDENTIALS',
            channel: 'email',
            message: 'apiKey missing',
        }),
    );
    const service = new MessagingService({ email: failing });

    await assert.rejects(
        () =>
            service.send({
                channel: 'email',
                to: 'a@b.co',
                subject: 's',
                body: 'b',
                credentials: { apiKey: '', from: '' } as TenantEmailCredentials,
            }),
        (err: unknown) =>
            err instanceof MessagingAdapterError && err.code === 'MISSING_CREDENTIALS',
    );
});

test('MessagingService — template source preferred over inline body when `template` provided', async () => {
    const emailAdapter = createRecordingAdapter<TenantEmailCredentials>('email');
    const service = new MessagingService({ email: emailAdapter });

    await service.send({
        channel: 'email',
        to: 'a@b.co',
        template: { subject: 'Subject {{x}}', body: 'Body {{x}}' },
        vars: { x: 'Y' },
        credentials: emailCreds,
    });

    assert.equal(emailAdapter.calls[0]!.input.rendered.subject, 'Subject Y');
    assert.equal(emailAdapter.calls[0]!.input.rendered.body, 'Body Y');
});
