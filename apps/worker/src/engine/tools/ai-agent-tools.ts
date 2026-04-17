export type AIAgentToolRisk = 'low' | 'medium' | 'high';
export type AIAgentToolCategory = 'safe' | 'medium' | 'network';
export type AIAgentToolImplementationStatus = 'ready' | 'stub';

export interface AIAgentToolDefinition {
    name: string;
    description: string;
    phase: number;
    risk: AIAgentToolRisk;
    category: AIAgentToolCategory;
    implementationStatus: AIAgentToolImplementationStatus;
    auth: string;
}

/**
 * Production-ready tool catalog. Tools with no real provider integration
 * (e.g. send_email_sms, request_approval) are intentionally excluded and cannot
 * be referenced in ai_agent configs.
 *
 * Categories:
 *   - safe   : tenant-scoped reads, no external I/O
 *   - medium : writes or enqueues tenant-scoped side effects
 *   - network: performs outbound HTTP(S); REQUIRES non-empty allowedOutboundDomains
 */
export const AI_AGENT_TOOL_CATALOG: AIAgentToolDefinition[] = [
    {
        name: 'get_run_context',
        description: 'Read current run context payload for the active workflow execution.',
        phase: 0,
        risk: 'low',
        category: 'safe',
        implementationStatus: 'ready',
        auth: 'Only the active workflow run can access its context.',
    },
    {
        name: 'get_workflow_context',
        description: 'Inspect workflow run state, optional logs, and step outputs.',
        phase: 2,
        risk: 'low',
        category: 'safe',
        implementationStatus: 'ready',
        auth: 'Only the running workflow can inspect its own context.',
    },
    {
        name: 'list_workflows',
        description: 'List workflows available to the tenant with optional filtering.',
        phase: 2,
        risk: 'low',
        category: 'safe',
        implementationStatus: 'ready',
        auth: 'Tenant-scoped workflow visibility.',
    },
    {
        name: 'trigger_workflow',
        description: 'Enqueue another workflow run for this tenant.',
        phase: 3,
        risk: 'low',
        category: 'medium',
        implementationStatus: 'ready',
        auth: 'Requires tenant-scoped workflow execution permission.',
    },
    {
        name: 'schedule_followup',
        description: 'Schedule a delayed follow-up callback or workflow trigger.',
        phase: 4,
        risk: 'medium',
        category: 'medium',
        implementationStatus: 'ready',
        auth: 'Tenant-scoped scheduling permissions and audit trail required.',
    },
    {
        name: 'fetch_url',
        description: 'Fetch a document or page over HTTP(S). Read-only GET.',
        phase: 0,
        risk: 'medium',
        category: 'network',
        implementationStatus: 'ready',
        auth: 'Tenant-scoped domain allowlist required.',
    },
    {
        name: 'call_rest_api',
        description: 'Call an approved external REST API endpoint with strict controls.',
        phase: 3,
        risk: 'high',
        category: 'network',
        implementationStatus: 'ready',
        auth: 'Domain allowlist plus secrets-vault credential references required.',
    },
] as const;

export const AI_AGENT_TOOL_NAMES = AI_AGENT_TOOL_CATALOG.map((tool) => tool.name);
export type AIAgentToolName = (typeof AI_AGENT_TOOL_NAMES)[number];

export const AI_AGENT_NETWORK_TOOLS: ReadonlySet<string> = new Set(
    AI_AGENT_TOOL_CATALOG.filter((tool) => tool.category === 'network').map((tool) => tool.name),
);

export function isSupportedAIAgentTool(value: string): value is AIAgentToolName {
    return (AI_AGENT_TOOL_NAMES as string[]).includes(value);
}

export function isNetworkTool(name: string): boolean {
    return AI_AGENT_NETWORK_TOOLS.has(name);
}
