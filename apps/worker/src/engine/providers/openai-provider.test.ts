import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AgentProviderError } from './agent-provider.js';
import { OpenAIProvider } from './openai-provider.js';

test('OpenAIProvider normalizes final text and tool calls', async () => {
    const provider = new OpenAIProvider({
        apiKey: 'test-key',
        allowedOutboundDomains: ['api.openai.com'],
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
        new Response(
            JSON.stringify({
                choices: [
                    {
                        finish_reason: 'tool_calls',
                        message: {
                            content: 'Done',
                            tool_calls: [
                                {
                                    id: 'call_1',
                                    type: 'function',
                                    function: {
                                        name: 'list_workflows',
                                        arguments: JSON.stringify({ limit: 10 }),
                                    },
                                },
                            ],
                        },
                    },
                ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
        );

    try {
        const result = await provider.generate({
            model: 'gpt-4o-mini',
            systemPrompt: 'sys',
            userPrompt: 'user',
            temperature: 0.2,
            tools: [{ name: 'list_workflows', description: 'list' }],
            timeoutMs: 2000,
            maxRetries: 1,
        });

        assert.equal(result.provider, 'openai');
        assert.equal(result.finalText, 'Done');
        assert.equal(result.toolCalls.length, 1);
        assert.equal(result.toolCalls[0]?.name, 'list_workflows');
        assert.deepEqual(result.toolCalls[0]?.arguments, { limit: 10 });
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test('OpenAIProvider retries on retryable provider failure', async () => {
    const provider = new OpenAIProvider({
        apiKey: 'test-key',
        allowedOutboundDomains: ['api.openai.com'],
    });

    const originalFetch = globalThis.fetch;
    let attempts = 0;
    globalThis.fetch = async () => {
        attempts += 1;
        if (attempts === 1) {
            return new Response(
                JSON.stringify({ error: { message: 'temporary failure' } }),
                { status: 500, headers: { 'content-type': 'application/json' } },
            );
        }

        return new Response(
            JSON.stringify({
                choices: [
                    {
                        finish_reason: 'stop',
                        message: { content: 'Recovered' },
                    },
                ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
        );
    };

    try {
        const result = await provider.generate({
            model: 'gpt-4o-mini',
            systemPrompt: 'sys',
            userPrompt: 'user',
            temperature: 0.2,
            tools: [],
            timeoutMs: 2000,
            maxRetries: 1,
        });

        assert.equal(attempts, 2);
        assert.equal(result.finalText, 'Recovered');
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test('OpenAIProvider returns non-retryable error on 4xx', async () => {
    const provider = new OpenAIProvider({
        apiKey: 'test-key',
        allowedOutboundDomains: ['api.openai.com'],
    });

    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
        new Response(
            JSON.stringify({ error: { message: 'bad request' } }),
            { status: 400, headers: { 'content-type': 'application/json' } },
        );

    try {
        await assert.rejects(
            () =>
                provider.generate({
                    model: 'gpt-4o-mini',
                    systemPrompt: 'sys',
                    userPrompt: 'user',
                    temperature: 0.2,
                    tools: [],
                    timeoutMs: 2000,
                    maxRetries: 1,
                }),
            (error: unknown) => {
                assert.ok(error instanceof AgentProviderError);
                assert.equal(error.code, 'AI_PROVIDER_ERROR');
                assert.equal(error.retryable, false);
                return true;
            },
        );
    } finally {
        globalThis.fetch = originalFetch;
    }
});
