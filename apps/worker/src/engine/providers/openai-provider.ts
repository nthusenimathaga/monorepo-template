import {
    AgentProviderError,
    type AgentMessage,
    type AgentProvider,
    type AgentProviderGenerateInput,
    type AgentProviderGenerateOutput,
    type AgentProviderToolDefinition,
    type AgentToolCall,
} from './agent-provider.js';

interface OpenAIProviderOptions {
    apiKey?: string;
    allowedOutboundDomains: string[];
}

interface OpenAIChatCompletionResponse {
    choices?: Array<{
        finish_reason?: string | null;
        message?: {
            content?: string | null;
            tool_calls?: Array<{
                id?: string;
                type?: string;
                function?: {
                    name?: string;
                    arguments?: string;
                };
            }>;
        };
    }>;
    usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
    };
    error?: {
        message?: string;
    };
}

export class OpenAIProvider implements AgentProvider {
    private readonly apiKey?: string;
    private readonly allowedOutboundDomains: string[];

    constructor(options: OpenAIProviderOptions) {
        this.apiKey = options.apiKey;
        this.allowedOutboundDomains = options.allowedOutboundDomains;
    }

    async generate(input: AgentProviderGenerateInput): Promise<AgentProviderGenerateOutput> {
        this.assertConfig();

        const url = 'https://api.openai.com/v1/chat/completions';
        this.assertDomainAllowed(url);

        const payload = {
            model: input.model,
            temperature: input.temperature,
            messages: buildMessages(input),
            tools: toOpenAITools(input.tools ?? []),
        };

        const response = await withRetry<OpenAIChatCompletionResponse>({
            maxRetries: input.maxRetries,
            task: async () => {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), input.timeoutMs);
                try {
                    const httpResponse = await fetch(url, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            Authorization: `Bearer ${this.apiKey}`,
                        },
                        body: JSON.stringify(payload),
                        signal: controller.signal,
                    });

                    const json = (await httpResponse.json()) as OpenAIChatCompletionResponse;
                    if (!httpResponse.ok) {
                        throw new AgentProviderError(
                            json.error?.message || `AI provider request failed with ${httpResponse.status}`,
                            {
                                code: 'AI_PROVIDER_ERROR',
                                retryable: isRetryableStatus(httpResponse.status),
                                status: httpResponse.status,
                            },
                        );
                    }

                    return json;
                } catch (error) {
                    if (error instanceof AgentProviderError) {
                        throw error;
                    }

                    if (error instanceof Error && error.name === 'AbortError') {
                        throw new AgentProviderError(
                            `ai_agent provider request timed out after ${input.timeoutMs}ms`,
                            { code: 'AI_STEP_TIMEOUT', retryable: false },
                        );
                    }

                    throw new AgentProviderError(
                        error instanceof Error ? error.message : 'Unknown AI provider error',
                        { code: 'AI_PROVIDER_ERROR', retryable: true },
                    );
                } finally {
                    clearTimeout(timeout);
                }
            },
        });

        const choice = response.choices?.[0];
        const finalText = choice?.message?.content?.trim() || '';
        const toolCalls = normalizeToolCalls(choice?.message?.tool_calls ?? []);

        return {
            provider: 'openai',
            model: input.model,
            finalText,
            toolCalls,
            stopReason: String(choice?.finish_reason ?? 'unknown'),
            usage: {
                promptTokens: toFiniteInt(response.usage?.prompt_tokens),
                completionTokens: toFiniteInt(response.usage?.completion_tokens),
                totalTokens: toFiniteInt(response.usage?.total_tokens),
            },
            raw: response,
        };
    }

    private assertConfig(): void {
        if (!this.apiKey) {
            throw new AgentProviderError('OPENAI_API_KEY is required for ai_agent steps', {
                code: 'MISSING_OPENAI_API_KEY',
                retryable: false,
            });
        }
    }

    private assertDomainAllowed(url: string): void {
        if (this.allowedOutboundDomains.length === 0) {
            return;
        }

        const host = new URL(url).hostname.toLowerCase();
        if (!this.allowedOutboundDomains.includes(host)) {
            throw new AgentProviderError(
                `Outbound domain not allowed for provider call: ${host}`,
                { code: 'OUTBOUND_DOMAIN_NOT_ALLOWED', retryable: false },
            );
        }
    }
}

function buildMessages(input: AgentProviderGenerateInput): unknown[] {
    const messages: unknown[] = [{ role: 'system', content: input.systemPrompt }];

    if (input.conversationHistory && input.conversationHistory.length > 0) {
        for (const msg of input.conversationHistory) {
            if (msg.role === 'user') {
                messages.push({ role: 'user', content: msg.content });
            } else if (msg.role === 'assistant') {
                const assistantMsg: Record<string, unknown> = {
                    role: 'assistant',
                    content: msg.content,
                };
                if (msg.toolCalls && msg.toolCalls.length > 0) {
                    assistantMsg['tool_calls'] = msg.toolCalls.map((tc) => ({
                        id: tc.id,
                        type: 'function',
                        function: {
                            name: tc.name,
                            arguments: JSON.stringify(tc.arguments),
                        },
                    }));
                }
                messages.push(assistantMsg);
            } else if (msg.role === 'tool') {
                messages.push({
                    role: 'tool',
                    tool_call_id: msg.toolCallId,
                    content: msg.content,
                });
            }
        }
    } else {
        messages.push({ role: 'user', content: input.userPrompt });
    }

    return messages;
}

function toOpenAITools(tools: AgentProviderToolDefinition[]) {
    return tools.map((tool) => ({
        type: 'function',
        function: {
            name: tool.name,
            description: tool.description,
            parameters: tool.inputSchema ?? {
                type: 'object',
                properties: {},
                additionalProperties: true,
            },
        },
    }));
}

function normalizeToolCalls(
    toolCalls: Array<{
        id?: string;
        type?: string;
        function?: {
            name?: string;
            arguments?: string;
        };
    }>,
): AgentToolCall[] {
    return toolCalls
        .filter((item) => item.type === 'function' && item.function?.name)
        .map((item, index) => ({
            id: item.id || `tool_call_${index + 1}`,
            name: String(item.function?.name),
            arguments: safeParseJSONObject(item.function?.arguments),
        }));
}

function safeParseJSONObject(value: string | undefined): Record<string, unknown> {
    if (!value) return {};

    try {
        const parsed = JSON.parse(value) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
        }
        return {};
    } catch {
        return {};
    }
}

async function withRetry<T>(options: {
    maxRetries: number;
    task: () => Promise<T>;
}): Promise<T> {
    let attempts = 0;
    let lastError: unknown;

    while (attempts <= options.maxRetries) {
        try {
            return await options.task();
        } catch (error) {
            lastError = error;
            if (!(error instanceof AgentProviderError) || !error.retryable || attempts === options.maxRetries) {
                throw error;
            }
        }
        attempts += 1;
    }

    throw lastError;
}

function isRetryableStatus(status: number): boolean {
    return status === 429 || status >= 500;
}

function toFiniteInt(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
    return Math.floor(value);
}
