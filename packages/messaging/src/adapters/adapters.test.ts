import test from 'node:test';
import assert from 'node:assert/strict';
import { ResendEmailAdapter } from './resend-email.adapter.js';
import { BulkSmsAdapter } from './bulksms.adapter.js';
import { MessagingAdapterError } from '../errors.js';

type FetchFn = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

function withFetch<T>(impl: FetchFn, run: () => Promise<T>): Promise<T> {
    const original = globalThis.fetch;
    globalThis.fetch = impl as typeof globalThis.fetch;
    return run().finally(() => {
        globalThis.fetch = original;
    });
}

// --- ResendEmailAdapter ---

test('ResendEmailAdapter — posts to resend with tenant credentials and returns provider id', async () => {
    const captured: { url?: string; init?: RequestInit } = {};
    const resp = new Response(JSON.stringify({ id: 're_123' }), { status: 200 });
    const adapter = new ResendEmailAdapter();

    await withFetch(
        async (url, init) => {
            captured.url = String(url);
            captured.init = init;
            return resp;
        },
        async () => {
            const out = await adapter.send(
                {
                    to: 'alice@example.com',
                    rendered: { subject: 'Hi', body: 'Hello' },
                    idempotencyKey: 'idem-1',
                },
                { apiKey: 'sk_tenant', from: 'no-reply@tenant.test' },
            );
            assert.equal(out.providerMessageId, 're_123');
        },
    );

    assert.equal(captured.url, 'https://api.resend.com/emails');
    const headers = captured.init?.headers as Record<string, string> | undefined;
    assert.ok(headers?.['Authorization']?.includes('sk_tenant'), 'uses tenant api key');
    assert.equal(headers?.['Idempotency-Key'], 'idem-1');
    const body = JSON.parse(String(captured.init?.body)) as { from: string; to: string[]; subject: string };
    assert.equal(body.from, 'no-reply@tenant.test');
    assert.deepEqual(body.to, ['alice@example.com']);
    assert.equal(body.subject, 'Hi');
});

test('ResendEmailAdapter — MISSING_CREDENTIALS when apiKey absent', async () => {
    const adapter = new ResendEmailAdapter();
    await assert.rejects(
        () =>
            adapter.send(
                { to: 'a@b.co', rendered: { subject: 'x', body: 'y' } },
                { apiKey: '', from: 'f@f.co' },
            ),
        (err: unknown) =>
            err instanceof MessagingAdapterError && err.code === 'MISSING_CREDENTIALS',
    );
});

test('ResendEmailAdapter — PROVIDER_ERROR on 4xx (non-retryable)', async () => {
    const resp = new Response(JSON.stringify({ message: 'Invalid from address' }), {
        status: 422,
    });
    const adapter = new ResendEmailAdapter();

    await withFetch(
        async () => resp,
        async () => {
            await assert.rejects(
                () =>
                    adapter.send(
                        { to: 'a@b.co', rendered: { subject: 's', body: 'b' } },
                        { apiKey: 'k', from: 'f@f.co' },
                    ),
                (err: unknown) => {
                    if (!(err instanceof MessagingAdapterError)) return false;
                    assert.equal(err.code, 'PROVIDER_ERROR');
                    assert.equal(err.retryable, false);
                    assert.equal(err.providerStatus, 422);
                    return true;
                },
            );
        },
    );
});

test('ResendEmailAdapter — PROVIDER_ERROR on 5xx is retryable', async () => {
    const resp = new Response('{}', { status: 503 });
    const adapter = new ResendEmailAdapter();

    await withFetch(
        async () => resp,
        async () => {
            await assert.rejects(
                () =>
                    adapter.send(
                        { to: 'a@b.co', rendered: { subject: 's', body: 'b' } },
                        { apiKey: 'k', from: 'f@f.co' },
                    ),
                (err: unknown) =>
                    err instanceof MessagingAdapterError &&
                    err.code === 'PROVIDER_ERROR' &&
                    err.retryable === true,
            );
        },
    );
});

test('ResendEmailAdapter — NETWORK_ERROR on fetch throw is retryable', async () => {
    const adapter = new ResendEmailAdapter();
    await withFetch(
        async () => {
            throw new Error('ECONNREFUSED');
        },
        async () => {
            await assert.rejects(
                () =>
                    adapter.send(
                        { to: 'a@b.co', rendered: { subject: 's', body: 'b' } },
                        { apiKey: 'k', from: 'f@f.co' },
                    ),
                (err: unknown) =>
                    err instanceof MessagingAdapterError &&
                    err.code === 'NETWORK_ERROR' &&
                    err.retryable === true,
            );
        },
    );
});

// --- BulkSmsAdapter ---

test('BulkSmsAdapter — posts basic-auth request and returns message id', async () => {
    const captured: { init?: RequestInit } = {};
    const resp = new Response(JSON.stringify({ id: 'sms_42' }), { status: 200 });
    const adapter = new BulkSmsAdapter();

    await withFetch(
        async (_, init) => {
            captured.init = init;
            return resp;
        },
        async () => {
            const out = await adapter.send(
                { to: '+15551234567', rendered: { body: 'Your code 1234' } },
                { tokenId: 'tok', tokenSecret: 'sec', from: 'MyApp' },
            );
            assert.equal(out.providerMessageId, 'sms_42');
        },
    );

    const headers = captured.init?.headers as Record<string, string>;
    const authHeader = headers['Authorization'] ?? '';
    assert.ok(authHeader.startsWith('Basic '));
    const decoded = Buffer.from(authHeader.slice('Basic '.length), 'base64').toString();
    assert.equal(decoded, 'tok:sec');

    const body = JSON.parse(String(captured.init?.body)) as { to: string; body: string; from?: string };
    assert.equal(body.to, '+15551234567');
    assert.equal(body.from, 'MyApp');
});

test('BulkSmsAdapter — MISSING_CREDENTIALS when tokenSecret empty', async () => {
    const adapter = new BulkSmsAdapter();
    await assert.rejects(
        () =>
            adapter.send(
                { to: '+1', rendered: { body: 'x' } },
                { tokenId: 'tok', tokenSecret: '' },
            ),
        (err: unknown) =>
            err instanceof MessagingAdapterError && err.code === 'MISSING_CREDENTIALS',
    );
});

test('BulkSmsAdapter — PROVIDER_ERROR on 401 is non-retryable', async () => {
    const resp = new Response(JSON.stringify({ description: 'bad creds' }), { status: 401 });
    const adapter = new BulkSmsAdapter();

    await withFetch(
        async () => resp,
        async () => {
            await assert.rejects(
                () =>
                    adapter.send(
                        { to: '+1', rendered: { body: 'x' } },
                        { tokenId: 't', tokenSecret: 's' },
                    ),
                (err: unknown) =>
                    err instanceof MessagingAdapterError &&
                    err.code === 'PROVIDER_ERROR' &&
                    err.providerStatus === 401 &&
                    err.retryable === false,
            );
        },
    );
});

test('BulkSmsAdapter — 429 classified as retryable', async () => {
    const resp = new Response('{}', { status: 429 });
    const adapter = new BulkSmsAdapter();

    await withFetch(
        async () => resp,
        async () => {
            await assert.rejects(
                () =>
                    adapter.send(
                        { to: '+1', rendered: { body: 'x' } },
                        { tokenId: 't', tokenSecret: 's' },
                    ),
                (err: unknown) =>
                    err instanceof MessagingAdapterError &&
                    err.code === 'PROVIDER_ERROR' &&
                    err.retryable === true,
            );
        },
    );
});
