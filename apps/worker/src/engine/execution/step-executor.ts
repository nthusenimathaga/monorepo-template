import type { WorkflowStep, StepExecutionResult } from '../../types/workflow.js';
import { logger } from '../../config/logger.js';
import { env } from '../../config/env.js';
import { randomUUID } from 'node:crypto';
import { trace, SpanStatusCode } from '@opentelemetry/api';
import {
    AI_AGENT_TOOL_CATALOG,
    AI_AGENT_TOOL_NAMES,
    type AIAgentToolName,
    isSupportedAIAgentTool,
} from '../tools/ai-agent-tools.js';
import { AgentProviderError, createAgentProvider, type AgentMessage, type AgentToolCall } from '../providers/agent-provider.js';
import { executeToolCall, type ToolExecutionResult } from '../tools/tool-executor.js';
import type { ToolExecutionRuntime } from '../tools/tool-registry.js';
import { incrementAgentRun, incrementAgentToolCall, incrementAgentOutboundCall, tryAcquireConcurrentAgentSlot, releaseConcurrentAgentSlot } from './agent-quota.js';
import { isAIAgentKillSwitchActive, isTenantInRollout } from './rollout.js';
import { executeSendMessageStep } from './send-message.js';
import {
    InMemoryMessagingRateLimiter,
    NoopMessagingRateLimiter,
    type MessagingRateLimiter,
} from '../../utils/messaging-rate-limit.js';
import {
    executeApiCallStep,
    executeCreateRecordStep,
    executeFetchDataStep,
    executeLogEventStep,
    executeLoopRecordsStep,
    executeUpdateRecordStep,
} from './step-handlers.js';

const tracer = trace.getTracer('neon-monorepo-worker.ai-agent');
/** Phase 8 — narrower tracer used for step-type spans (non-AI). */
const stepTracer = trace.getTracer('neon-monorepo-worker.step');

/**
 * Process-scoped messaging rate limiter (Phase 8). Installed as a no-op
 * when `MESSAGING_RATE_LIMIT_ENABLED=false`. A single fixed-window counter
 * per (tenantId, channel) pair guards against runaway workflows before we
 * hit the provider API. Cross-process accuracy is best-effort today; a
 * distributed Redis-backed variant is the next step.
 */
const messagingRateLimiter: MessagingRateLimiter = env.messagingRateLimit.enabled
    ? new InMemoryMessagingRateLimiter({
        limit: env.messagingRateLimit.limit,
        windowMs: env.messagingRateLimit.windowMs,
    })
    : new NoopMessagingRateLimiter();

/**
 * Canonical tenant secret key for per-tenant AI provider credentials.
 * A tenant can register its own OpenAI API key via the tenant secrets API;
 * when present, the worker uses it for ai_agent steps. Falls back to the
 * platform-wide OPENAI_API_KEY env only when no tenant secret is registered.
 * This keeps key material scoped per-tenant and avoids one tenant's traffic
 * burning through another tenant's quota or credit.
 */
const PROVIDER_SECRET_KEYS: Record<'openai', string> = {
    openai: 'openai_api_key',
};

async function resolveProviderApiKey(
    provider: 'openai',
    runtime: ToolExecutionRuntime,
): Promise<string | undefined> {
    const secretKey = PROVIDER_SECRET_KEYS[provider];
    try {
        const tenantKey = await runtime.resolveSecret(secretKey);
        if (tenantKey && tenantKey.length > 0) {
            logger.debug(
                { tenantId: runtime.tenantId, provider, source: 'tenant_secret' },
                'ai_agent provider key resolved from tenant secret',
            );
            return tenantKey;
        }
    } catch (err) {
        logger.warn(
            { tenantId: runtime.tenantId, provider, err: err instanceof Error ? err.message : String(err) },
            'ai_agent tenant provider-key lookup failed, falling back to platform key',
        );
    }

    const platformKey = process.env['OPENAI_API_KEY'];
    if (platformKey) {
        logger.debug(
            { tenantId: runtime.tenantId, provider, source: 'platform_env' },
            'ai_agent provider key resolved from platform env',
        );
    }
    return platformKey;
}

type ConditionOperator = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'exists';

type AIAgentOutputMode = 'text' | 'json';
const AI_PROVIDER_MAX_RETRIES = 2;

interface AIAgentConfig {
    provider: 'openai';
    model: string;
    systemPrompt: string;
    prompt: string;
    tools: AIAgentToolName[];
    maxIterations: number;
    maxToolCallsPerStep: number;
    stepTimeoutMs: number;
    maxResponseBytes: number;
    allowedOutboundDomains: string[];
    temperature: number;
    outputMode: AIAgentOutputMode;
    featureFlags: {
        enableToolCalls: boolean;
        includeExecutionTrace: boolean;
    };
    memory: {
        enabled: boolean;
        maxMessages: number;
        maxCharsPerMessage: number;
        maxInjectedChars: number;
    };
}

/**
 * Execute a single workflow step
 * Routes to appropriate handler based on step type
 */
export async function executeStep(
    step: WorkflowStep,
    context: Record<string, unknown>,
    runtime: ToolExecutionRuntime,
): Promise<StepExecutionResult> {
    // Phase 8 — wrap every step execution in an OTel span so the
    // distributed trace carries through to Honeycomb. AI-agent steps emit
    // their own nested spans via the existing `tracer` binding; this
    // outer span is the attachment point.
    return stepTracer.startActiveSpan(
        `workflow.step.${step.type}`,
        {
            attributes: {
                'workflow.tenant_id': runtime.tenantId,
                'workflow.workflow_id': runtime.workflowId,
                'workflow.workflow_run_id': runtime.workflowRunId,
                'workflow.step_id': step.id,
                'workflow.step_key': runtime.stepKey,
                'workflow.step_type': step.type,
            },
        },
        async (span) => {
            const startTime = Date.now();
            try {
                logger.info({ stepId: step.id, stepType: step.type }, 'Executing workflow step');

                let result: StepExecutionResult = await routeStep(step, context, runtime);

                const duration = Date.now() - startTime;
                logger.info(
                    { stepId: step.id, success: result.success, duration },
                    'Step execution completed',
                );
                span.setAttribute('workflow.step.success', result.success);
                span.setAttribute('workflow.step.duration_ms', duration);
                if (!result.success && result.error) {
                    span.setAttribute('workflow.step.error_code', result.error.code);
                    span.setStatus({ code: SpanStatusCode.ERROR, message: result.error.message });
                }
                return result;
            } catch (error) {
                const duration = Date.now() - startTime;
                logger.error(
                    { stepId: step.id, error, duration },
                    'Step execution failed with exception',
                );
                span.setAttribute('workflow.step.duration_ms', duration);
                span.setStatus({
                    code: SpanStatusCode.ERROR,
                    message: error instanceof Error ? error.message : 'Unknown error',
                });
                return {
                    success: false,
                    error: {
                        code: 'EXECUTION_ERROR',
                        message: error instanceof Error ? error.message : 'Unknown error',
                        details: error instanceof Error ? { stack: error.stack } : undefined,
                    },
                };
            } finally {
                span.end();
            }
        },
    );
}

/** Route a step to its handler; extracted so the span wrapper stays tidy. */
async function routeStep(
    step: WorkflowStep,
    context: Record<string, unknown>,
    runtime: ToolExecutionRuntime,
): Promise<StepExecutionResult> {
    switch (step.type) {
        case 'trigger':
            return executeTrigggerStep(step, context);
        case 'delay':
            return executeDelayStep(step, context);
        case 'condition':
            return executeConditionStep(step, context);
        case 'ai_agent':
            return executeAIAgentStep(step, context, runtime);
        case 'send_message':
            return executeSendMessageStep(step, context, runtime, { rateLimiter: messagingRateLimiter });
        case 'fetch_data':
            return executeFetchDataStep(step, context, runtime);
        case 'api_call':
            return executeApiCallStep(step, context, runtime);
        case 'loop_records':
            return executeLoopRecordsStep(step, context, runtime);
        case 'create_record':
            return executeCreateRecordStep(step, context, runtime);
        case 'update_record':
            return executeUpdateRecordStep(step, context, runtime);
        case 'log_event':
            return executeLogEventStep(step, context, runtime);
        default:
            return {
                success: false,
                error: {
                    code: 'UNKNOWN_STEP_TYPE',
                    message: `Unknown step type: ${step.type}`,
                },
            };
    }
}

/**
 * Trigger step (initial step, returns workflow inputs)
 */
async function executeTrigggerStep(
    step: WorkflowStep,
    context: Record<string, unknown>,
): Promise<StepExecutionResult> {
    // Trigger step passes through trigger payload as output
    return {
        success: true,
        output: context,
    };
}

/**
 * Delay step (pause execution for specified duration)
 */
async function executeDelayStep(
    step: WorkflowStep,
    _context: Record<string, unknown>,
): Promise<StepExecutionResult> {
    const delayMs = (step.config?.delayMs as number) || 1000;

    if (delayMs > env.worker.stepTimeoutMs) {
        return {
            success: false,
            error: {
                code: 'TIMEOUT_EXCEEDED',
                message: `Delay duration ${delayMs}ms exceeds step timeout ${env.worker.stepTimeoutMs}ms`,
            },
        };
    }

    await new Promise((resolve) => setTimeout(resolve, delayMs));

    return {
        success: true,
        output: { delayedMs: delayMs },
    };
}

/**
 * Condition step (branching): evaluates a predicate and emits branch metadata.
 */
async function executeConditionStep(
    step: WorkflowStep,
    context: Record<string, unknown>,
): Promise<StepExecutionResult> {
    const leftPath = String(step.config?.leftPath ?? 'trigger');
    const right = step.config?.right;
    const operator = String(step.config?.operator ?? 'exists') as ConditionOperator;

    const left = readPath(context, leftPath);
    const passed = evaluateCondition(left, right, operator);

    const trueBranchSteps = asStringArray(step.config?.trueBranchSteps);
    const falseBranchSteps = asStringArray(step.config?.falseBranchSteps);
    const skipSteps = passed ? falseBranchSteps : trueBranchSteps;

    return {
        success: true,
        output: {
            passed,
            leftPath,
            operator,
            left,
            right,
            __skipSteps: skipSteps,
        },
    };
}

/**
 * AI agent step: iterative ReAct loop — model request → tool calls → tool results → repeat.
 */
async function executeAIAgentStep(
    step: WorkflowStep,
    context: Record<string, unknown>,
    runtime: ToolExecutionRuntime,
): Promise<StepExecutionResult> {
    // Phase 7 rollout controls — evaluate before the tenant policy so a global
    // incident response (kill switch) or a canary ramp (rolloutPercent) always
    // wins over per-tenant enablement.
    if (isAIAgentKillSwitchActive()) {
        logger.warn(
            { alert: 'AI_AGENT_KILL_SWITCH', tenantId: runtime.tenantId, stepId: step.id },
            'ai_agent step rejected by global kill switch',
        );
        return {
            success: false,
            error: {
                code: 'AI_AGENT_KILL_SWITCH',
                message: 'AI agent execution is globally disabled by kill switch',
            },
        };
    }

    if (!isTenantInRollout(runtime.tenantId)) {
        logger.info(
            { tenantId: runtime.tenantId, stepId: step.id },
            'ai_agent step skipped — tenant outside current rollout percentage',
        );
        return {
            success: false,
            error: {
                code: 'AI_AGENT_NOT_IN_ROLLOUT',
                message: 'AI agent is not enabled for this tenant in the current rollout',
            },
        };
    }

    if (!runtime.aiAgentPolicy.enabled) {
        return {
            success: false,
            error: {
                code: 'AI_AGENT_DISABLED',
                message: 'AI agent execution is disabled for this tenant',
            },
        };
    }

    const runQuota = await incrementAgentRun(runtime.tenantId, runtime.aiAgentPolicy.maxRunsPerHour);
    if (!runQuota.ok) {
        return {
            success: false,
            error: {
                code: 'QUOTA_EXCEEDED',
                message: 'AI agent runs-per-hour quota exceeded for this tenant',
                details: { retryAfterMs: runQuota.retryAfterMs, bucket: 'runs' },
            },
        };
    }

    const slotAcquired = await tryAcquireConcurrentAgentSlot(
        runtime.tenantId,
        runtime.aiAgentPolicy.maxConcurrentSteps,
    );
    if (!slotAcquired) {
        logger.warn(
            {
                alert: 'AGENT_CONCURRENCY_EXCEEDED',
                tenantId: runtime.tenantId,
                limit: runtime.aiAgentPolicy.maxConcurrentSteps,
            },
            'ai_agent concurrent step limit exceeded',
        );
        return {
            success: false,
            error: {
                code: 'QUOTA_EXCEEDED',
                message: 'AI agent concurrent-steps quota exceeded for this tenant',
                details: { bucket: 'concurrent_ai', limit: runtime.aiAgentPolicy.maxConcurrentSteps },
            },
        };
    }

    try {
        return await runAIAgentStepBody(step, context, runtime);
    } finally {
        await releaseConcurrentAgentSlot(runtime.tenantId);
    }
}

async function runAIAgentStepBody(
    step: WorkflowStep,
    context: Record<string, unknown>,
    runtime: ToolExecutionRuntime,
): Promise<StepExecutionResult> {
    const configResult = parseAIAgentConfig(step.config);
    if (!configResult.ok) {
        return {
            success: false,
            error: {
                code: 'INVALID_AI_AGENT_CONFIG',
                message: configResult.message,
            },
        };
    }

    const config = configResult.value;
    const prompt = interpolateTemplate(config.prompt, context);

    // --- Phase 4: Correlation ID and loop-scoped logger ---
    const loopId = randomUUID();
    runtime.agentLoopId = loopId;
    const agentLogger = logger.child({
        loopId,
        tenantId: runtime.tenantId,
        workflowRunId: runtime.workflowRunId,
        stepKey: runtime.stepKey,
    });

    const provider = createAgentProvider({
        provider: config.provider,
        apiKey: await resolveProviderApiKey(config.provider, runtime),
        allowedOutboundDomains: config.allowedOutboundDomains,
    });

    const enabledToolNames = config.featureFlags.enableToolCalls ? config.tools : [];

    const enabledTools = AI_AGENT_TOOL_CATALOG
        .filter((tool) => enabledToolNames.includes(tool.name as AIAgentToolName))
        .map((tool) => ({
            name: tool.name,
            description: tool.description,
        }));

    const runScopedMemoryMessages = config.memory.enabled
        ? collectRunScopedMemoryMessages(context, step.id, config.memory)
        : [];

    agentLogger.info({
        provider: config.provider,
        model: config.model,
        enabledTools: enabledTools.map((t) => t.name),
        featureFlags: config.featureFlags,
        memory: {
            enabled: config.memory.enabled,
            injectedMessages: runScopedMemoryMessages.length,
        },
        maxIterations: config.maxIterations,
        maxToolCallsPerStep: config.maxToolCallsPerStep,
        stepTimeoutMs: config.stepTimeoutMs,
    }, 'ai_agent loop start');

    // --- Agent loop state ---
    const conversationHistory: AgentMessage[] = [];
    if (runScopedMemoryMessages.length > 0) {
        conversationHistory.push({
            role: 'user',
            content: formatRunScopedMemoryPrompt(runScopedMemoryMessages),
        });
    }
    conversationHistory.push({ role: 'user', content: prompt });
    const allToolCalls: AgentToolCall[] = [];
    const allToolResults: ToolExecutionResult[] = [];
    const iterationTrail: Array<{
        iteration: number;
        toolCallCount: number;
        stopReason: string;
        latencyMs: number;
    }> = [];

    let iteration = 0;
    let finalText = '';
    let finalStopReason = 'unknown';
    // Aggregated token usage across every provider call in this agent loop.
    // Captured here (not per-iteration) so billing / abuse detection sees the
    // total cost of a single ai_agent step, even when the loop runs many turns.
    const usageTotal = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
    const loopStart = Date.now();
    const loopDeadline = loopStart + config.stepTimeoutMs;

    // --- Iterative loop ---
    while (iteration < config.maxIterations) {
        const remainingMs = loopDeadline - Date.now();
        if (remainingMs <= 0) {
            finalStopReason = 'timeout';
            agentLogger.warn({ iteration }, 'ai_agent step timeout reached before max iterations');
            break;
        }

        iteration++;
        const iterationStart = Date.now();
        agentLogger.debug({ iteration, remainingMs }, 'ai_agent iteration start');

        let providerResponse;
        try {
            const outboundQuota = await incrementAgentOutboundCall(
                runtime.tenantId,
                runtime.aiAgentPolicy.maxOutboundCallsPerHour,
            );
            if (!outboundQuota.ok) {
                agentLogger.warn({
                    alert: 'AGENT_OUTBOUND_QUOTA_EXCEEDED',
                    tenantId: runtime.tenantId,
                    retryAfterMs: outboundQuota.retryAfterMs,
                }, 'ai_agent outbound-call quota exceeded');
                return {
                    success: false,
                    error: {
                        code: 'QUOTA_EXCEEDED',
                        message: 'AI agent outbound-calls-per-hour quota exceeded for this tenant',
                        details: { retryAfterMs: outboundQuota.retryAfterMs, bucket: 'outbound' },
                    },
                };
            }

            providerResponse = await tracer.startActiveSpan(
                'ai_agent.provider_call',
                {
                    attributes: {
                        'ai.provider': config.provider,
                        'ai.model': config.model,
                        'ai.iteration': iteration,
                        'tenant.id': runtime.tenantId,
                        'workflow.run_id': runtime.workflowRunId,
                        'workflow.step_key': runtime.stepKey,
                    },
                },
                async (span) => {
                    try {
                        const response = await provider.generate({
                            model: config.model,
                            systemPrompt: config.systemPrompt,
                            userPrompt: prompt,
                            temperature: config.temperature,
                            tools: enabledTools,
                            timeoutMs: remainingMs,
                            maxRetries: AI_PROVIDER_MAX_RETRIES,
                            conversationHistory,
                        });
                        span.setAttribute('ai.stop_reason', response.stopReason);
                        span.setAttribute('ai.tool_call_count', response.toolCalls.length);
                        span.setAttribute('ai.usage.prompt_tokens', response.usage.promptTokens);
                        span.setAttribute('ai.usage.completion_tokens', response.usage.completionTokens);
                        span.setAttribute('ai.usage.total_tokens', response.usage.totalTokens);
                        return response;
                    } catch (err) {
                        span.recordException(err as Error);
                        span.setStatus({
                            code: SpanStatusCode.ERROR,
                            message: err instanceof Error ? err.message : String(err),
                        });
                        throw err;
                    } finally {
                        span.end();
                    }
                },
            );
        } catch (error) {
            const errorCode = error instanceof AgentProviderError ? error.code : 'AI_PROVIDER_ERROR';
            agentLogger.error(
                { iteration, alert: 'AGENT_PROVIDER_ERROR', errorCode },
                'ai_agent provider call failed',
            );
            if (error instanceof AgentProviderError) {
                return {
                    success: false,
                    error: {
                        code: error.code,
                        message: error.message,
                        details: error.status
                            ? { status: error.status, retryable: error.retryable }
                            : { retryable: error.retryable },
                    },
                };
            }
            return {
                success: false,
                error: {
                    code: 'AI_PROVIDER_ERROR',
                    message: error instanceof Error ? error.message : 'Unknown AI provider error',
                },
            };
        }

        finalText = providerResponse.finalText;
        finalStopReason = providerResponse.stopReason;

        // Aggregate token usage — see `usageTotal` declaration above for rationale.
        usageTotal.promptTokens += providerResponse.usage.promptTokens;
        usageTotal.completionTokens += providerResponse.usage.completionTokens;
        usageTotal.totalTokens += providerResponse.usage.totalTokens;

        const iterationLatencyMs = Date.now() - iterationStart;
        const iterationToolCalls = config.featureFlags.enableToolCalls
            ? providerResponse.toolCalls.slice(0, config.maxToolCallsPerStep)
            : [];

        agentLogger.info({
            iteration,
            stopReason: providerResponse.stopReason,
            toolCallCount: iterationToolCalls.length,
            latencyMs: iterationLatencyMs,
            usage: providerResponse.usage,
        }, 'ai_agent iteration provider response');

        iterationTrail.push({
            iteration,
            toolCallCount: iterationToolCalls.length,
            stopReason: providerResponse.stopReason,
            latencyMs: iterationLatencyMs,
        });

        // Stop: model produced a final answer with no tool calls
        if (iterationToolCalls.length === 0) {
            break;
        }

        // Execute tool calls sequentially so each can be individually timed and logged
        const iterationToolResults: ToolExecutionResult[] = [];
        for (const toolCall of iterationToolCalls) {
            const toolQuota = await incrementAgentToolCall(runtime.tenantId, runtime.aiAgentPolicy.maxToolCallsPerHour);
            if (!toolQuota.ok) {
                iterationToolResults.push({
                    toolCallId: toolCall.id,
                    toolName: toolCall.name,
                    success: false,
                    error: {
                        code: 'QUOTA_EXCEEDED',
                        message: 'AI agent tool-calls-per-hour quota exceeded for this tenant',
                        details: { retryAfterMs: toolQuota.retryAfterMs, bucket: 'tool_calls' },
                    },
                });
                agentLogger.warn({
                    alert: 'AGENT_TOOL_QUOTA_EXCEEDED',
                    tenantId: runtime.tenantId,
                    retryAfterMs: toolQuota.retryAfterMs,
                }, 'ai_agent tool-call quota exceeded');
                continue;
            }

            agentLogger.debug(
                { iteration, toolCallId: toolCall.id, toolName: toolCall.name },
                'ai_agent tool call start',
            );
            const toolStart = Date.now();
            const toolResult = await tracer.startActiveSpan(
                'ai_agent.tool_call',
                {
                    attributes: {
                        'ai.tool.name': toolCall.name,
                        'ai.tool.call_id': toolCall.id,
                        'ai.iteration': iteration,
                        'tenant.id': runtime.tenantId,
                        'workflow.run_id': runtime.workflowRunId,
                        'workflow.step_key': runtime.stepKey,
                    },
                },
                async (span) => {
                    try {
                        const result = await executeToolCall(toolCall, runtime, config.tools);
                        span.setAttribute('ai.tool.success', result.success);
                        if (!result.success && result.error) {
                            span.setAttribute('ai.tool.error_code', result.error.code);
                            span.setStatus({ code: SpanStatusCode.ERROR, message: result.error.message });
                        }
                        return result;
                    } catch (err) {
                        span.recordException(err as Error);
                        span.setStatus({
                            code: SpanStatusCode.ERROR,
                            message: err instanceof Error ? err.message : String(err),
                        });
                        throw err;
                    } finally {
                        span.end();
                    }
                },
            );
            const toolLatencyMs = Date.now() - toolStart;

            agentLogger.info({
                iteration,
                toolCallId: toolResult.toolCallId,
                toolName: toolResult.toolName,
                success: toolResult.success,
                latencyMs: toolLatencyMs,
                ...(toolResult.error ? { errorCode: toolResult.error.code } : {}),
            }, 'ai_agent tool call result');

            iterationToolResults.push(toolResult);
        }

        allToolCalls.push(...iterationToolCalls);
        allToolResults.push(...iterationToolResults);

        // Inject assistant message (with tool calls) and tool results back into history
        conversationHistory.push({
            role: 'assistant',
            content: providerResponse.finalText || null,
            toolCalls: iterationToolCalls,
        });

        for (const result of iterationToolResults) {
            conversationHistory.push({
                role: 'tool',
                toolCallId: result.toolCallId,
                content: result.success
                    ? JSON.stringify(result.output ?? {})
                    : JSON.stringify({ error: result.error }),
            });
        }
    }

    // If we exhausted iterations while still receiving tool calls, record that
    if (iteration >= config.maxIterations && finalStopReason !== 'stop' && allToolCalls.length > 0) {
        finalStopReason = 'max_iterations';
    }

    const totalDurationMs = Date.now() - loopStart;
    const toolFailures = allToolResults.filter((r) => !r.success).length;
    const toolSuccesses = allToolResults.length - toolFailures;

    // --- Alerts ---
    if (finalStopReason === 'max_iterations') {
        agentLogger.warn({
            alert: 'AGENT_MAX_ITERATIONS_REACHED',
            iterations: iteration,
            maxIterations: config.maxIterations,
            totalToolCalls: allToolCalls.length,
        }, 'ai_agent max iterations reached without final answer');
    }

    if (toolFailures >= 3 || (allToolResults.length > 0 && toolFailures / allToolResults.length > 0.5)) {
        agentLogger.warn({
            alert: 'AGENT_TOOL_FAILURE_SPIKE',
            toolFailures,
            totalToolCalls: allToolResults.length,
        }, 'ai_agent tool failure spike detected');
    }

    agentLogger.info({
        stopReason: finalStopReason,
        iterations: iteration,
        totalToolCalls: allToolCalls.length,
        toolSuccesses,
        toolFailures,
        durationMs: totalDurationMs,
    }, 'ai_agent loop end');

    // Billing / cost-control event. Emitted at info level with a dedicated alert
    // tag so downstream log pipelines (Loki, CloudWatch Insights) can aggregate
    // per-tenant spend without parsing every iteration line. Fields are flat
    // and stable on purpose — keep them that way when adding new providers.
    agentLogger.info({
        alert: 'AGENT_USAGE',
        tenantId: runtime.tenantId,
        workflowRunId: runtime.workflowRunId,
        stepKey: runtime.stepKey,
        provider: config.provider,
        model: config.model,
        iterations: iteration,
        promptTokens: usageTotal.promptTokens,
        completionTokens: usageTotal.completionTokens,
        totalTokens: usageTotal.totalTokens,
        durationMs: totalDurationMs,
    }, 'ai_agent token usage');

    const responseSize = byteSize(finalText);
    if (responseSize > config.maxResponseBytes) {
        return {
            success: false,
            error: {
                code: 'AI_RESPONSE_TOO_LARGE',
                message: `ai_agent response size ${responseSize} exceeds maxResponseBytes ${config.maxResponseBytes}`,
            },
        };
    }

    const memorySnapshot = config.memory.enabled
        ? buildMemorySnapshot({
            stepId: step.id,
            prompt,
            finalText,
            toolResults: allToolResults,
            memoryConfig: config.memory,
        })
        : undefined;

    return {
        success: true,
        output: {
            provider: config.provider,
            model: config.model,
            outputMode: config.outputMode,
            tools: config.tools,
            featureFlags: config.featureFlags,
            memory: {
                enabled: config.memory.enabled,
                injectedMessages: runScopedMemoryMessages.length,
                retainedMessages: memorySnapshot?.messages.length ?? 0,
            },
            text: finalText,
            stopReason: finalStopReason,
            iterations: iteration,
            // Aggregate token usage for this step — consumers can sum across step_runs
            // for per-run / per-tenant billing without re-parsing logs.
            usage: { ...usageTotal },
            ...(memorySnapshot ? { __aiMemory: memorySnapshot } : {}),
            ...(config.featureFlags.includeExecutionTrace
                ? {
                    iterationTrail,
                    toolCalls: allToolCalls,
                    toolResults: allToolResults,
                }
                : {}),
        },
    };
}

function parseAIAgentConfig(config: Record<string, unknown>): { ok: true; value: AIAgentConfig } | { ok: false; message: string } {
    const provider = String(config?.provider ?? 'openai');
    if (provider !== 'openai') {
        return { ok: false, message: `Unsupported AI provider: ${provider}` };
    }

    const model = String(config?.model ?? 'gpt-4o-mini').trim();
    if (!model || model.length > 100) {
        return { ok: false, message: 'ai_agent model must be 1-100 characters' };
    }

    const systemPrompt = String(config?.systemPrompt ?? 'You are a workflow automation assistant.').trim();
    if (!systemPrompt || systemPrompt.length > 6000) {
        return { ok: false, message: 'ai_agent systemPrompt must be 1-6000 characters' };
    }

    const prompt = String(config?.prompt ?? '').trim();
    if (!prompt || prompt.length > 12000) {
        return { ok: false, message: 'ai_agent prompt must be 1-12000 characters' };
    }

    const tools = parseTools(config?.tools);
    if (!tools.ok) return tools;

    const maxIterations = parseIntInRange(config?.maxIterations, 1, 12, 6, 'maxIterations');
    if (!maxIterations.ok) return maxIterations;

    const maxToolCallsPerStep = parseIntInRange(config?.maxToolCallsPerStep, 1, 25, 10, 'maxToolCallsPerStep');
    if (!maxToolCallsPerStep.ok) return maxToolCallsPerStep;

    const stepTimeoutMs = parseIntInRange(config?.stepTimeoutMs, 1000, 300000, 120000, 'stepTimeoutMs');
    if (!stepTimeoutMs.ok) return stepTimeoutMs;

    const maxResponseBytes = parseIntInRange(config?.maxResponseBytes, 1024, 1000000, 100000, 'maxResponseBytes');
    if (!maxResponseBytes.ok) return maxResponseBytes;

    const allowedOutboundDomains = parseDomains(config?.allowedOutboundDomains);
    if (!allowedOutboundDomains.ok) return allowedOutboundDomains;

    const temperature = Number(config?.temperature ?? 0.2);
    if (!Number.isFinite(temperature) || temperature < 0 || temperature > 1) {
        return { ok: false, message: 'ai_agent temperature must be between 0 and 1' };
    }

    const outputMode = String(config?.outputMode ?? 'text');
    if (outputMode !== 'text' && outputMode !== 'json') {
        return { ok: false, message: 'ai_agent outputMode must be either text or json' };
    }

    const featureFlags = parseFeatureFlags(config?.featureFlags);
    if (!featureFlags.ok) return featureFlags;

    const memory = parseMemoryConfig(config?.memory);
    if (!memory.ok) return memory;

    return {
        ok: true,
        value: {
            provider: 'openai',
            model,
            systemPrompt,
            prompt,
            tools: tools.value,
            maxIterations: maxIterations.value,
            maxToolCallsPerStep: maxToolCallsPerStep.value,
            stepTimeoutMs: stepTimeoutMs.value,
            maxResponseBytes: maxResponseBytes.value,
            allowedOutboundDomains: allowedOutboundDomains.value,
            temperature,
            outputMode,
            featureFlags: featureFlags.value,
            memory: memory.value,
        },
    };
}

function parseFeatureFlags(
    value: unknown,
): { ok: true; value: { enableToolCalls: boolean; includeExecutionTrace: boolean } } | { ok: false; message: string } {
    if (value === undefined) {
        return {
            ok: true,
            value: {
                enableToolCalls: true,
                includeExecutionTrace: true,
            },
        };
    }

    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return { ok: false, message: 'ai_agent featureFlags must be an object' };
    }

    const flags = value as Record<string, unknown>;

    const enableToolCallsRaw = flags['enableToolCalls'];
    if (enableToolCallsRaw !== undefined && typeof enableToolCallsRaw !== 'boolean') {
        return { ok: false, message: 'ai_agent featureFlags.enableToolCalls must be a boolean' };
    }

    const includeExecutionTraceRaw = flags['includeExecutionTrace'];
    if (includeExecutionTraceRaw !== undefined && typeof includeExecutionTraceRaw !== 'boolean') {
        return { ok: false, message: 'ai_agent featureFlags.includeExecutionTrace must be a boolean' };
    }

    return {
        ok: true,
        value: {
            enableToolCalls: enableToolCallsRaw ?? true,
            includeExecutionTrace: includeExecutionTraceRaw ?? true,
        },
    };
}

function parseMemoryConfig(
    value: unknown,
): {
    ok: true;
    value: { enabled: boolean; maxMessages: number; maxCharsPerMessage: number; maxInjectedChars: number };
} | { ok: false; message: string } {
    if (value === undefined) {
        return {
            ok: true,
            value: {
                enabled: false,
                maxMessages: 12,
                maxCharsPerMessage: 600,
                maxInjectedChars: 6000,
            },
        };
    }

    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return { ok: false, message: 'ai_agent memory must be an object' };
    }

    const memory = value as Record<string, unknown>;

    const enabled = memory['enabled'];
    if (enabled !== undefined && typeof enabled !== 'boolean') {
        return { ok: false, message: 'ai_agent memory.enabled must be a boolean' };
    }

    const maxMessages = parseIntInRange(memory['maxMessages'], 1, 50, 12, 'memory.maxMessages');
    if (!maxMessages.ok) return maxMessages;

    const maxCharsPerMessage = parseIntInRange(memory['maxCharsPerMessage'], 100, 4000, 600, 'memory.maxCharsPerMessage');
    if (!maxCharsPerMessage.ok) return maxCharsPerMessage;

    const maxInjectedChars = parseIntInRange(memory['maxInjectedChars'], 500, 20000, 6000, 'memory.maxInjectedChars');
    if (!maxInjectedChars.ok) return maxInjectedChars;

    return {
        ok: true,
        value: {
            enabled: enabled ?? false,
            maxMessages: maxMessages.value,
            maxCharsPerMessage: maxCharsPerMessage.value,
            maxInjectedChars: maxInjectedChars.value,
        },
    };
}

function parseTools(value: unknown): { ok: true; value: AIAgentToolName[] } | { ok: false; message: string } {
    if (value === undefined) {
        return { ok: true, value: [...AI_AGENT_TOOL_NAMES] };
    }
    if (!Array.isArray(value)) {
        return { ok: false, message: 'ai_agent tools must be an array' };
    }
    if (value.length > AI_AGENT_TOOL_NAMES.length) {
        return { ok: false, message: `ai_agent tools can include at most ${AI_AGENT_TOOL_NAMES.length} entries` };
    }
    const invalid = value.find((tool) => typeof tool !== 'string' || !isSupportedAIAgentTool(tool));
    if (invalid) {
        return { ok: false, message: `ai_agent tools contains unsupported tool: ${String(invalid)}` };
    }

    const deduped = [...new Set(value as AIAgentToolName[])];
    if (deduped.length !== value.length) {
        return { ok: false, message: 'ai_agent tools must not contain duplicates' };
    }
    return { ok: true, value: deduped };
}

function parseDomains(value: unknown): { ok: true; value: string[] } | { ok: false; message: string } {
    if (value === undefined) {
        return { ok: true, value: [] };
    }
    if (!Array.isArray(value)) {
        return { ok: false, message: 'ai_agent allowedOutboundDomains must be an array' };
    }
    if (value.length > 25) {
        return { ok: false, message: 'ai_agent allowedOutboundDomains supports at most 25 entries' };
    }
    const domainPattern = /^(?!-)[a-z0-9-]{1,63}(\.(?!-)[a-z0-9-]{1,63})+$/i;
    const normalized: string[] = [];
    for (const domain of value) {
        if (typeof domain !== 'string') {
            return { ok: false, message: 'ai_agent allowedOutboundDomains entries must be strings' };
        }
        const trimmed = domain.trim().toLowerCase();
        if (!domainPattern.test(trimmed)) {
            return { ok: false, message: `Invalid domain in ai_agent allowedOutboundDomains: ${domain}` };
        }
        normalized.push(trimmed);
    }
    return { ok: true, value: [...new Set(normalized)] };
}

function parseIntInRange(
    value: unknown,
    min: number,
    max: number,
    fallback: number,
    label: string,
): { ok: true; value: number } | { ok: false; message: string } {
    const parsed = value === undefined ? fallback : Number(value);
    if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
        return { ok: false, message: `ai_agent ${label} must be an integer between ${min} and ${max}` };
    }
    return { ok: true, value: parsed };
}

function collectRunScopedMemoryMessages(
    context: Record<string, unknown>,
    currentStepId: string,
    memoryConfig: { enabled: boolean; maxMessages: number; maxCharsPerMessage: number; maxInjectedChars: number },
): string[] {
    if (!memoryConfig.enabled) return [];

    const messages: string[] = [];
    for (const [stepId, output] of Object.entries(context)) {
        if (stepId === currentStepId) continue;
        if (!output || typeof output !== 'object') continue;

        const record = output as Record<string, unknown>;
        const aiMemory = record['__aiMemory'];
        if (aiMemory && typeof aiMemory === 'object') {
            const aiMemoryRecord = aiMemory as Record<string, unknown>;
            const storedMessages = aiMemoryRecord['messages'];
            if (Array.isArray(storedMessages)) {
                for (const item of storedMessages) {
                    if (typeof item === 'string' && item.trim().length > 0) {
                        messages.push(trimToLength(item.trim(), memoryConfig.maxCharsPerMessage));
                    }
                }
                continue;
            }
        }

        const legacyText = record['text'];
        if (typeof legacyText === 'string' && legacyText.trim().length > 0) {
            messages.push(trimToLength(`Step ${stepId} result: ${legacyText.trim()}`, memoryConfig.maxCharsPerMessage));
        }
    }

    return applyMessageBounds(messages, memoryConfig.maxMessages, memoryConfig.maxInjectedChars);
}

function formatRunScopedMemoryPrompt(messages: string[]): string {
    const body = messages.map((message, index) => `${index + 1}. ${message}`).join('\n');
    return `Run-scoped memory from prior steps:\n${body}`;
}

function buildMemorySnapshot(options: {
    stepId: string;
    prompt: string;
    finalText: string;
    toolResults: ToolExecutionResult[];
    memoryConfig: { enabled: boolean; maxMessages: number; maxCharsPerMessage: number; maxInjectedChars: number };
}): { version: number; stepId: string; updatedAt: string; messages: string[] } {
    const messages: string[] = [];

    messages.push(trimToLength(`Prompt: ${options.prompt}`, options.memoryConfig.maxCharsPerMessage));
    if (options.finalText.trim().length > 0) {
        messages.push(trimToLength(`Final answer: ${options.finalText.trim()}`, options.memoryConfig.maxCharsPerMessage));
    }

    const failed = options.toolResults.filter((result) => !result.success).slice(0, 3);
    for (const failure of failed) {
        const code = failure.error?.code ?? 'UNKNOWN';
        const message = failure.error?.message ?? 'Tool call failed';
        messages.push(
            trimToLength(
                `Tool failure (${failure.toolName}): ${code} - ${message}`,
                options.memoryConfig.maxCharsPerMessage,
            ),
        );
    }

    return {
        version: 1,
        stepId: options.stepId,
        updatedAt: new Date().toISOString(),
        messages: applyMessageBounds(messages, options.memoryConfig.maxMessages, options.memoryConfig.maxInjectedChars),
    };
}

function applyMessageBounds(messages: string[], maxMessages: number, maxChars: number): string[] {
    const boundedByCount = messages.slice(-maxMessages);
    const selected: string[] = [];
    let used = 0;

    for (let i = boundedByCount.length - 1; i >= 0; i--) {
        const message = boundedByCount[i]!;
        if (used + message.length > maxChars) {
            continue;
        }
        selected.push(message);
        used += message.length;
    }

    return selected.reverse();
}

function trimToLength(value: string, maxLength: number): string {
    if (value.length <= maxLength) return value;
    if (maxLength <= 3) return value.slice(0, maxLength);
    return `${value.slice(0, maxLength - 3)}...`;
}

function byteSize(value: string): number {
    return Buffer.byteLength(value, 'utf8');
}

function readPath(source: Record<string, unknown>, path: string): unknown {
    const parts = path.split('.').filter(Boolean);
    let cursor: unknown = source;
    for (const part of parts) {
        if (!cursor || typeof cursor !== 'object' || !(part in cursor)) {
            return undefined;
        }
        cursor = (cursor as Record<string, unknown>)[part];
    }
    return cursor;
}

function asStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value.filter((v): v is string => typeof v === 'string' && v.length > 0);
}

function evaluateCondition(left: unknown, right: unknown, operator: ConditionOperator): boolean {
    switch (operator) {
        case 'eq':
            return left === right;
        case 'neq':
            return left !== right;
        case 'gt':
            return Number(left) > Number(right);
        case 'gte':
            return Number(left) >= Number(right);
        case 'lt':
            return Number(left) < Number(right);
        case 'lte':
            return Number(left) <= Number(right);
        case 'contains':
            if (Array.isArray(left)) return left.includes(right);
            if (typeof left === 'string') return left.includes(String(right ?? ''));
            return false;
        case 'exists':
            return left !== undefined && left !== null;
        default:
            return false;
    }
}

function interpolateTemplate(template: string, context: Record<string, unknown>): string {
    return template.replace(/{{\s*([\w.]+)\s*}}/g, (_match, key: string) => {
        const value = readPath(context, key);
        if (value === undefined || value === null) return '';
        if (typeof value === 'string') return value;
        return JSON.stringify(value);
    });
}
