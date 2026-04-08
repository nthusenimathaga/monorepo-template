/**
 * Step type enumeration
 */
export type StepType = 'http' | 'delay' | 'condition' | 'ai_agent' | 'trigger';

/**
 * Step configuration within a DAG
 */
export interface WorkflowStep {
    id: string; // unique within workflow
    type: StepType;
    name: string;
    description?: string;
    dependsOn?: string[]; // step IDs this step depends on (empty = parallel start)
    config: Record<string, unknown>; // step-type specific config

    // Retry policy (applies only to failed steps)
    maxAttempts?: number;
    backoffMs?: number;
    timeoutMs?: number;
}

/**
 * DAG structure stored in database
 */
export interface WorkflowDAG {
    steps: WorkflowStep[];
    // edges are implicit via dependsOn, but can be explicit here for visualization
    edges?: Array<{ from: string; to: string }>;
}

/**
 * Workflow execution context (state passed between steps)
 */
export interface WorkflowContext {
    [stepId: string]: Record<string, unknown>; // output from each step
}

/**
 * Step execution result
 */
export interface StepExecutionResult {
    success: boolean;
    output?: Record<string, unknown>;
    error?: {
        code: string;
        message: string;
        details?: Record<string, unknown>;
    };
}
