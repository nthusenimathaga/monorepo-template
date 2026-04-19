import { OpenAIProvider } from './openai-provider.js';

export interface AgentProviderToolDefinition {
    name: string;
    description: string;
    inputSchema?: Record<string, unknown>;
}

export interface AgentToolCall {
    id: string;
    name: string;
    arguments: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Multi-turn conversation message types
// ---------------------------------------------------------------------------

export interface AgentUserMessage {
    role: 'user';
    content: string;
}

export interface AgentAssistantMessage {
    role: 'assistant';
    content: string | null;
    toolCalls?: AgentToolCall[];
}

export interface AgentToolResultMessage {
    role: 'tool';
    toolCallId: string;
    content: string;
}

export type AgentMessage = AgentUserMessage | AgentAssistantMessage | AgentToolResultMessage;

// ---------------------------------------------------------------------------

export interface AgentProviderGenerateInput {
    model: string;
    systemPrompt: string;
    /** Used only when conversationHistory is empty (first turn). */
    userPrompt: string;
    temperature: number;
    tools?: AgentProviderToolDefinition[];
    timeoutMs: number;
    maxRetries: number;
    /** Full conversation history for multi-turn loops. When non-empty, takes precedence over userPrompt. */
    conversationHistory?: AgentMessage[];
}

export interface AgentProviderTokenUsage {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
}

export interface AgentProviderGenerateOutput {
    provider: string;
    model: string;
    finalText: string;
    toolCalls: AgentToolCall[];
    stopReason: string;
    /**
     * Token usage reported by the provider for this call. Fields default to 0
     * when the provider does not return usage (e.g. error paths, mock providers).
     * Used for billing and abuse-detection — the ai_agent step executor sums
     * these across all iterations of the loop.
     */
    usage: AgentProviderTokenUsage;
    raw: unknown;
}

export class AgentProviderError extends Error {
    code: string;
    status?: number;
    retryable: boolean;

    constructor(message: string, options: { code: string; retryable?: boolean; status?: number }) {
        super(message);
        this.name = 'AgentProviderError';
        this.code = options.code;
        this.retryable = options.retryable ?? false;
        this.status = options.status;
    }
}

export interface AgentProvider {
    generate(input: AgentProviderGenerateInput): Promise<AgentProviderGenerateOutput>;
}

export function createAgentProvider(options: {
    provider: string;
    apiKey?: string;
    allowedOutboundDomains?: string[];
}): AgentProvider {
    if (options.provider === 'openai') {
        return new OpenAIProvider({
            apiKey: options.apiKey,
            allowedOutboundDomains: options.allowedOutboundDomains ?? [],
        });
    }

    throw new AgentProviderError(`Unsupported AI provider: ${options.provider}`, {
        code: 'UNSUPPORTED_AI_PROVIDER',
    });
}
