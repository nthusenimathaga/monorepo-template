export type StepType = 'trigger' | 'http' | 'delay' | 'condition' | 'ai_agent';

export interface WorkflowStep {
    id: string;
    type: StepType;
    name: string;
    description?: string;
    dependsOn?: string[];
    config: Record<string, unknown>;
    maxAttempts?: number;
    backoffMs?: number;
    timeoutMs?: number;
}

export interface WorkflowDAG {
    steps: WorkflowStep[];
    edges?: Array<{ from: string; to: string }>;
}
