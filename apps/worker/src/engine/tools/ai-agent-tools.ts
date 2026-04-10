export type AIAgentToolRisk = 'low' | 'medium' | 'high';

export interface AIAgentToolDefinition {
    name: string;
    description: string;
    phase: number;
    risk: AIAgentToolRisk;
    auth: string;
}

export const AI_AGENT_TOOL_CATALOG: AIAgentToolDefinition[] = [
    {
        name: 'fetch_url',
        description: 'Fetch a document or page over HTTP(S).',
        phase: 0,
        risk: 'medium',
        auth: 'Tenant-scoped domain allowlist required.',
    },
    {
        name: 'get_run_context',
        description: 'Read current run context payload for the active workflow execution.',
        phase: 0,
        risk: 'low',
        auth: 'Only the active workflow run can access its context.',
    },
    {
        name: 'list_workflows',
        description: 'List workflows available to the tenant with optional filtering.',
        phase: 2,
        risk: 'low',
        auth: 'Tenant-scoped workflow visibility.',
    },
    {
        name: 'trigger_workflow',
        description: 'Enqueue or trigger another workflow run.',
        phase: 3,
        risk: 'low',
        auth: 'Requires tenant-scoped workflow execution permission.',
    },
    {
        name: 'send_email_sms',
        description: 'Dispatch tenant-approved outbound communication by email or SMS.',
        phase: 0,
        risk: 'medium',
        auth: 'Requires tenant messaging permission and template/policy checks.',
    },
    {
        name: 'get_workflow_context',
        description: 'Inspect workflow run state, optional logs, and step outputs.',
        phase: 2,
        risk: 'low',
        auth: 'Only the running workflow can inspect its own context.',
    },
    {
        name: 'schedule_followup',
        description: 'Schedule a delayed follow-up callback or workflow trigger.',
        phase: 4,
        risk: 'medium',
        auth: 'Tenant-scoped scheduling permissions and audit trail required.',
    },
    {
        name: 'request_approval',
        description: 'Pause execution and request a human approval decision.',
        phase: 5,
        risk: 'medium',
        auth: 'Authorized requester and approver identity checks required.',
    },
    {
        name: 'call_rest_api',
        description: 'Call an approved external REST API endpoint with strict controls.',
        phase: 3,
        risk: 'high',
        auth: 'Domain allowlist plus secrets-vault credential references required.',
    },
] as const;

export const AI_AGENT_TOOL_NAMES = AI_AGENT_TOOL_CATALOG.map((tool) => tool.name);

export type AIAgentToolName = (typeof AI_AGENT_TOOL_NAMES)[number];

export function isSupportedAIAgentTool(value: string): value is AIAgentToolName {
    return AI_AGENT_TOOL_NAMES.includes(value);
}
