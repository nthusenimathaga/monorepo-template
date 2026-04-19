/**
 * OpenAI provider adapter tests.
 *
 * We stub the global `fetch` to return canned OpenAI chat-completion payloads
 * so we can verify:
 *   - response normalization (final text, tool calls, stop reason)
 *   - token usage extraction into the new AgentProviderGenerateOutput.usage
 *   - non-retryable 4xx errors surface as AgentProviderError with retryable=false
 *   - 5xx/429 responses are retried up to maxRetries and then fail
 *   - missing api key is rejected before any network call
 *   - outbound domain allowlist blocks disallowed hosts
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { OpenAIProvider } from '../../engine/providers/openai-provider.js';
import { AgentProviderError } from '../../engine/providers/agent-provider.js';

type FetchFn = typeof globalThis.fetch;

const originalFetch = globalThis.fetch;

function installFetchStub(
    handler: (url: string, init: RequestInit) => Promise<Response>,
): void {
    // Replace global fetch with a typed stub. We don't use node:test mock
    // helpers here because the SDK calls the global directly.
    globalThis.fetch = (async (url: URL | string | Request, init?: RequestInit) => {
        const target = typeof url === 'string' ? url : url.toString();
        return handler(target, init ?? {});
    }) as FetchFn;
}

function restoreFetch(): void {
    globalThis.fetch = originalFetch;
}

function okResponse(body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
    });
}

function errorResponse(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
    });
}

const generateInputBase = {
    model: 'gpt-4o-mini',
    systemPrompt: 'You are a helper.',
    userPrompt: 'Say hi.',
    temperature: 0.2,
    tools: [],
    timeoutMs: 5_000,
    maxRetries: 2,
};

describe('OpenAIProvider.generate', () => {
    beforeEach(() => {
        // Each test installs its own stub.
    });

    afterEach(() => {
        restoreFetch();
    });

    it('normalizes a final-text response and captures token usage', async () => {
        installFetchStub(async () =>
            okResponse({
                choices: [
                    {
                        finish_reason: 'stop',
                        message: { content: '  hello  ', tool_calls: [] },
                    },
                ],
                usage: { prompt_tokens: 42, completion_tokens: 7, total_tokens: 49 },
            }),
        );

        const provider = new OpenAIProvider({ apiKey: 'sk-test', allowedOutboundDomains: [] });
        const result = await provider.generate(generateInputBase);

        assert.equal(result.provider, 'openai');
        assert.equal(result.finalText, 'hello');
        assert.equal(result.stopReason, 'stop');
        assert.deepEqual(result.usage, { promptTokens: 42, completionTokens: 7, totalTokens: 49 });
        assert.deepEqual(result.toolCalls, []);
    });

    it('normalizes tool_calls from the OpenAI payload, parsing JSON arguments', async () => {
        installFetchStub(async () =>
            okResponse({
                choices: [
                    {
                        finish_reason: 'tool_calls',
                        message: {
                            content: null,
                            tool_calls: [
                                {
                                    id: 'call_1',
                                    type: 'function',
                                    function: {
                                        name: 'get_run_context',
                                        arguments: '{}',
                                    },
                                },
                                {
                                    id: 'call_2',
                                    type: 'function',
                                    function: {
                                        name: 'schedule_followup',
                                        arguments: '{"delay_seconds":30}',
                                    },
                                },
                            ],
                        },
                    },
                ],
                usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
            }),
        );

        const provider = new OpenAIProvider({ apiKey: 'sk-test', allowedOutboundDomains: [] });
        const result = await provider.generate(generateInputBase);

        assert.equal(result.toolCalls.length, 2);
        assert.equal(result.toolCalls[0]?.name, 'get_run_context');
        assert.deepEqual(result.toolCalls[0]?.arguments, {});
        assert.equal(result.toolCalls[1]?.name, 'schedule_followup');
        assert.deepEqual(result.toolCalls[1]?.arguments, { delay_seconds: 30 });
    });

    it('defaults usage to zeros when the provider omits the usage field', async () => {
        installFetchStub(async () =>
            okResponse({
                choices: [{ finish_reason: 'stop', message: { content: 'hi' } }],
            }),
        );

        const provider = new OpenAIProvider({ apiKey: 'sk-test', allowedOutboundDomains: [] });
        const result = await provider.generate(generateInputBase);

        assert.deepEqual(result.usage, { promptTokens: 0, completionTokens: 0, totalTokens: 0 });
    });

    it('surfaces 4xx as non-retryable AgentProviderError', async () => {
        let calls = 0;
        installFetchStub(async () => {
            calls++;
            return errorResponse(400, { error: { message: 'bad request' } });
        });

        const provider = new OpenAIProvider({ apiKey: 'sk-test', allowedOutboundDomains: [] });
        await assert.rejects(provider.generate(generateInputBase), (err: unknown) => {
            assert.ok(err instanceof AgentProviderError);
            assert.equal((err as AgentProviderError).retryable, false);
            assert.equal((err as AgentProviderError).status, 400);
            return true;
        });
        // No retries on 4xx — we only call fetch once.
        assert.equal(calls, 1);
    });

    it('retries retryable 5xx and eventually throws', async () => {
        let calls = 0;
        installFetchStub(async () => {
            calls++;
            return errorResponse(503, { error: { message: 'temporary outage' } });
        });

        const provider = new OpenAIProvider({ apiKey: 'sk-test', allowedOutboundDomains: [] });
        await assert.rejects(provider.generate({ ...generateInputBase, maxRetries: 2 }));
        // maxRetries=2 means 1 initial + 2 retries = 3 attempts.
        assert.equal(calls, 3);
    });

    it('rejects when OPENAI_API_KEY is missing before any network call', async () => {
        let fetched = false;
        installFetchStub(async () => {
            fetched = true;
            return okResponse({});
        });

        const provider = new OpenAIProvider({ apiKey: undefined, allowedOutboundDomains: [] });
        await assert.rejects(provider.generate(generateInputBase), (err: unknown) => {
            assert.ok(err instanceof AgentProviderError);
            assert.equal((err as AgentProviderError).code, 'MISSING_OPENAI_API_KEY');
            return true;
        });
        assert.equal(fetched, false, 'must not hit the network when credentials are missing');
    });

    it('blocks outbound calls when api.openai.com is not in the allowlist', async () => {
        let fetched = false;
        installFetchStub(async () => {
            fetched = true;
            return okResponse({});
        });

        const provider = new OpenAIProvider({
            apiKey: 'sk-test',
            allowedOutboundDomains: ['example.com'],
        });
        await assert.rejects(provider.generate(generateInputBase), (err: unknown) => {
            assert.ok(err instanceof AgentProviderError);
            assert.equal((err as AgentProviderError).code, 'OUTBOUND_DOMAIN_NOT_ALLOWED');
            return true;
        });
        assert.equal(fetched, false);
    });
});
