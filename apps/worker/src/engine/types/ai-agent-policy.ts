export interface TenantAIAgentPolicy {
    enabled: boolean;
    maxRunsPerHour: number;
    maxToolCallsPerHour: number;
    maxOutboundCallsPerHour: number;
    maxConcurrentSteps: number;
}

export const DEFAULT_TENANT_AI_AGENT_POLICY: TenantAIAgentPolicy = {
    enabled: true,
    maxRunsPerHour: 500,
    maxToolCallsPerHour: 5000,
    maxOutboundCallsPerHour: 1000,
    maxConcurrentSteps: 20,
};
