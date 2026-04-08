import type { WorkflowStep, StepExecutionResult } from '../types/workflow.js';
import { logger } from '../config/logger.js';
import { env } from '../config/env.js';

type ConditionOperator = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'exists';

/**
 * Execute a single workflow step
 * Routes to appropriate handler based on step type
 */
export async function executeStep(
    step: WorkflowStep,
    context: Record<string, unknown>,
): Promise<StepExecutionResult> {
    const startTime = Date.now();

    try {
        logger.info({ stepId: step.id, stepType: step.type }, 'Executing workflow step');

        // Route to step-type-specific handler
        let result: StepExecutionResult;

        switch (step.type) {
            case 'trigger':
                result = await executeTrigggerStep(step, context);
                break;

            case 'delay':
                result = await executeDelayStep(step, context);
                break;

            case 'http':
                result = { success: false, error: { code: 'NOT_IMPLEMENTED', message: 'HTTP step handler not implemented in Phase 1' } };
                break;

            case 'condition':
                result = await executeConditionStep(step, context);
                break;

            case 'ai_agent':
                result = await executeAIAgentStep(step, context);
                break;

            default:
                result = {
                    success: false,
                    error: {
                        code: 'UNKNOWN_STEP_TYPE',
                        message: `Unknown step type: ${step.type}`,
                    },
                };
        }

        const duration = Date.now() - startTime;
        logger.info(
            { stepId: step.id, success: result.success, duration },
            'Step execution completed',
        );

        return result;
    } catch (error) {
        const duration = Date.now() - startTime;
        logger.error(
            { stepId: step.id, error, duration },
            'Step execution failed with exception',
        );

        return {
            success: false,
            error: {
                code: 'EXECUTION_ERROR',
                message: error instanceof Error ? error.message : 'Unknown error',
                details: error instanceof Error ? { stack: error.stack } : undefined,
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
 * AI agent step (Phase 4): calls configured provider and returns model output.
 */
async function executeAIAgentStep(
    step: WorkflowStep,
    context: Record<string, unknown>,
): Promise<StepExecutionResult> {
    const provider = String(step.config?.provider ?? 'openai');

    if (provider !== 'openai') {
        return {
            success: false,
            error: {
                code: 'UNSUPPORTED_AI_PROVIDER',
                message: `Unsupported AI provider: ${provider}`,
            },
        };
    }

    const apiKey = process.env['OPENAI_API_KEY'];
    if (!apiKey) {
        return {
            success: false,
            error: {
                code: 'MISSING_OPENAI_API_KEY',
                message: 'OPENAI_API_KEY is required for ai_agent steps',
            },
        };
    }

    const model = String(step.config?.model ?? 'gpt-4o-mini');
    const systemPrompt = String(step.config?.systemPrompt ?? 'You are a workflow automation assistant.');
    const userPromptTemplate = String(step.config?.prompt ?? 'Summarize this JSON context: {{trigger}}');
    const temperature = Number(step.config?.temperature ?? 0.2);

    const prompt = interpolateTemplate(userPromptTemplate, context);

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
            model,
            temperature,
            messages: [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: prompt },
            ],
        }),
    });

    const json = (await response.json()) as {
        choices?: Array<{ message?: { content?: string | null } }>;
        error?: { message?: string };
    };

    if (!response.ok) {
        return {
            success: false,
            error: {
                code: 'AI_PROVIDER_ERROR',
                message: json.error?.message || `AI provider request failed with ${response.status}`,
            },
        };
    }

    const text = json.choices?.[0]?.message?.content?.trim() || '';

    return {
        success: true,
        output: {
            provider,
            model,
            text,
            raw: json,
        },
    };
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
