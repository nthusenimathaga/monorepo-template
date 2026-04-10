import type { AIAgentToolName } from './ai-agent-tools.js';
import {
    getToolDefinition,
    type ToolError,
    type ToolExecutionRuntime,
} from './tool-registry.js';

export interface ToolCallRequest {
    id: string;
    name: string;
    arguments: Record<string, unknown>;
}

export interface ToolExecutionResult {
    toolCallId: string;
    toolName: string;
    success: boolean;
    output?: Record<string, unknown>;
    error?: ToolError;
}

export async function executeToolCall(
    toolCall: ToolCallRequest,
    runtime: ToolExecutionRuntime,
    enabledTools: AIAgentToolName[],
): Promise<ToolExecutionResult> {
    if (!enabledTools.includes(toolCall.name as AIAgentToolName)) {
        return {
            toolCallId: toolCall.id,
            toolName: toolCall.name,
            success: false,
            error: {
                code: 'TOOL_NOT_ENABLED',
                message: `Tool ${toolCall.name} is not enabled for this step`,
            },
        };
    }

    const definition = getToolDefinition(toolCall.name);
    if (!definition) {
        return {
            toolCallId: toolCall.id,
            toolName: toolCall.name,
            success: false,
            error: {
                code: 'TOOL_NOT_FOUND',
                message: `Tool ${toolCall.name} is not registered`,
            },
        };
    }

    const parsed = definition.parseArgs(toolCall.arguments);
    if (!parsed.ok) {
        return {
            toolCallId: toolCall.id,
            toolName: toolCall.name,
            success: false,
            error: parsed.error,
        };
    }

    const auth = await definition.authorize(runtime, parsed.value);
    if (!auth.ok) {
        return {
            toolCallId: toolCall.id,
            toolName: toolCall.name,
            success: false,
            error: auth.error,
        };
    }

    try {
        const output = await definition.execute(runtime, parsed.value);
        return {
            toolCallId: toolCall.id,
            toolName: toolCall.name,
            success: true,
            output,
        };
    } catch (error) {
        return {
            toolCallId: toolCall.id,
            toolName: toolCall.name,
            success: false,
            error: {
                code: 'TOOL_EXECUTION_FAILED',
                message: error instanceof Error ? error.message : 'Unknown tool execution error',
            },
        };
    }
}
