import { and, desc, eq } from 'drizzle-orm';
import { tenantSchema, type TenantDb } from '@neon-monorepo/db';
import type { WorkflowStepMessage } from '@neon-monorepo/sqs';
import { AI_AGENT_TOOL_CATALOG, type AIAgentToolName } from './ai-agent-tools.js';

export interface ToolExecutionRuntime {
    tenantId: string;
    workflowRunId: string;
    workflowId: string;
    stepKey: string;
    stepType: string;
    context: Record<string, unknown>;
    allowedOutboundDomains: string[];
    tenantDb: TenantDb;
    enqueueMessages: (messages: WorkflowStepMessage[]) => Promise<unknown>;
    /** Correlation ID for the ai_agent loop. Set by executeAIAgentStep; undefined for non-agent steps. */
    agentLoopId?: string;
}

export interface ToolError {
    code: string;
    message: string;
    details?: Record<string, unknown>;
}

type ParseResult<T> =
    | { ok: true; value: T }
    | { ok: false; error: ToolError };

type AuthorizeResult =
    | { ok: true }
    | { ok: false; error: ToolError };

export interface ToolDefinition<TArgs> {
    name: AIAgentToolName;
    description: string;
    inputSchema: Record<string, unknown>;
    parseArgs: (args: unknown) => ParseResult<TArgs>;
    authorize: (runtime: ToolExecutionRuntime, args: TArgs) => Promise<AuthorizeResult>;
    execute: (runtime: ToolExecutionRuntime, args: TArgs) => Promise<Record<string, unknown>>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type GenericToolDefinition = ToolDefinition<any>;

interface TriggerWorkflowArgs {
    workflow_id: string;
    trigger_type?: 'immediate' | 'scheduled' | 'conditional';
    delay_seconds?: number;
    condition?: string;
    input_data?: Record<string, unknown>;
    wait_for_completion?: boolean;
    timeout_seconds?: number;
}

interface ListWorkflowsArgs {
    search?: string;
    tags?: string[];
    limit?: number;
    offset?: number;
}

interface GetWorkflowContextArgs {
    include_logs?: boolean;
    include_step_outputs?: boolean;
}

interface ScheduleFollowupArgs {
    delay_seconds: number;
    step_key?: string;
    workflow_id?: string;
    payload?: Record<string, unknown>;
}

interface RequestApprovalArgs {
    title: string;
    description?: string;
    approvers: string[];
    timeout_seconds?: number;
}

interface CallRestApiArgs {
    endpoint: string;
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    headers?: Record<string, string>;
    query_params?: Record<string, string | number | boolean>;
    body?: Record<string, unknown>;
    auth_key?: string;
    timeout_seconds?: number;
}

interface FetchUrlArgs {
    url: string;
    method?: 'GET';
    headers?: Record<string, string>;
    timeout_seconds?: number;
}

interface SendEmailSmsArgs {
    channel: 'email' | 'sms';
    to: string;
    message: string;
}

const TOOL_TIMEOUT_MAX_SECONDS = 60;
const CALL_REST_REQUEST_MAX_BYTES = 1_000_000;
const CALL_REST_RESPONSE_MAX_BYTES = 10_000_000;

const definitions: GenericToolDefinition[] = [
    {
        name: 'get_run_context',
        description: getDescription('get_run_context'),
        inputSchema: { type: 'object', additionalProperties: false, properties: {} },
        parseArgs: (args) => parseStrictEmptyObject(args, 'get_run_context'),
        authorize: async (runtime) => requireTenantRuntime(runtime),
        execute: async (runtime) => ({ context: runtime.context }),
    },
    {
        name: 'get_workflow_context',
        description: getDescription('get_workflow_context'),
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            properties: {
                include_logs: { type: 'boolean' },
                include_step_outputs: { type: 'boolean' },
            },
        },
        parseArgs: (args) => {
            const parsed = parseStrictObject(args, ['include_logs', 'include_step_outputs'], 'get_workflow_context');
            if (!parsed.ok) return parsed;

            const includeLogs = parsed.value['include_logs'];
            const includeStepOutputs = parsed.value['include_step_outputs'];

            if (includeLogs !== undefined && typeof includeLogs !== 'boolean') {
                return invalidArgs('get_workflow_context', 'include_logs must be a boolean');
            }
            if (includeStepOutputs !== undefined && typeof includeStepOutputs !== 'boolean') {
                return invalidArgs('get_workflow_context', 'include_step_outputs must be a boolean');
            }

            return {
                ok: true,
                value: {
                    include_logs: includeLogs ?? false,
                    include_step_outputs: includeStepOutputs ?? true,
                } as GetWorkflowContextArgs,
            };
        },
        authorize: async (runtime) => requireTenantRuntime(runtime),
        execute: async (runtime, args) => {
            const [run] = await runtime.tenantDb
                .select()
                .from(tenantSchema.workflowRuns)
                .where(eq(tenantSchema.workflowRuns.id, runtime.workflowRunId))
                .limit(1);

            const result: Record<string, unknown> = {
                run: run
                    ? {
                        id: run.id,
                        workflowId: run.workflowId,
                        status: run.status,
                        triggerType: run.triggerType,
                        startedAt: run.startedAt,
                        completedAt: run.completedAt,
                    }
                    : null,
            };

            if (args.include_step_outputs ?? true) {
                const steps = await runtime.tenantDb
                    .select({
                        stepKey: tenantSchema.workflowStepRuns.stepKey,
                        stepType: tenantSchema.workflowStepRuns.stepType,
                        status: tenantSchema.workflowStepRuns.status,
                        output: tenantSchema.workflowStepRuns.output,
                    })
                    .from(tenantSchema.workflowStepRuns)
                    .where(eq(tenantSchema.workflowStepRuns.runId, runtime.workflowRunId))
                    .orderBy(tenantSchema.workflowStepRuns.createdAt);
                result['steps'] = steps;
            }

            if (args.include_logs) {
                const logs = await runtime.tenantDb
                    .select({
                        level: tenantSchema.workflowLogs.level,
                        message: tenantSchema.workflowLogs.message,
                        metadata: tenantSchema.workflowLogs.metadata,
                        createdAt: tenantSchema.workflowLogs.createdAt,
                    })
                    .from(tenantSchema.workflowLogs)
                    .where(eq(tenantSchema.workflowLogs.runId, runtime.workflowRunId))
                    .orderBy(tenantSchema.workflowLogs.createdAt);
                result['logs'] = logs;
            }

            return result;
        },
    },
    {
        name: 'list_workflows',
        description: getDescription('list_workflows'),
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            properties: {
                search: { type: 'string' },
                tags: { type: 'array', items: { type: 'string' } },
                limit: { type: 'number' },
                offset: { type: 'number' },
            },
        },
        parseArgs: (args) => {
            const parsed = parseStrictObject(args, ['search', 'tags', 'limit', 'offset'], 'list_workflows');
            if (!parsed.ok) return parsed;

            const search = parsed.value['search'];
            const tags = parsed.value['tags'];
            const limit = parsed.value['limit'];
            const offset = parsed.value['offset'];
            const hasLimit = limit !== undefined;
            const hasOffset = offset !== undefined;
            const limitNumber = Number(limit);
            const offsetNumber = Number(offset);

            if (search !== undefined && typeof search !== 'string') {
                return invalidArgs('list_workflows', 'search must be a string');
            }
            if (tags !== undefined && (!Array.isArray(tags) || tags.some((tag) => typeof tag !== 'string'))) {
                return invalidArgs('list_workflows', 'tags must be an array of strings');
            }
            if (hasLimit && (!Number.isInteger(limitNumber) || limitNumber < 1 || limitNumber > 100)) {
                return invalidArgs('list_workflows', 'limit must be an integer between 1 and 100');
            }
            if (hasOffset && (!Number.isInteger(offsetNumber) || offsetNumber < 0)) {
                return invalidArgs('list_workflows', 'offset must be an integer >= 0');
            }

            return {
                ok: true,
                value: {
                    search,
                    tags: tags as string[] | undefined,
                    limit: hasLimit ? limitNumber : 20,
                    offset: hasOffset ? offsetNumber : 0,
                } as ListWorkflowsArgs,
            };
        },
        authorize: async (runtime) => requireTenantRuntime(runtime),
        execute: async (runtime, args) => {
            let rows = await runtime.tenantDb
                .select({
                    id: tenantSchema.workflows.id,
                    name: tenantSchema.workflows.name,
                    description: tenantSchema.workflows.description,
                    status: tenantSchema.workflows.status,
                    updatedAt: tenantSchema.workflows.updatedAt,
                })
                .from(tenantSchema.workflows)
                .orderBy(desc(tenantSchema.workflows.createdAt))
                .limit(args.limit ?? 20)
                .offset(args.offset ?? 0);

            if (args.search && args.search.trim().length > 0) {
                const lower = args.search.toLowerCase();
                rows = rows.filter((row) =>
                    row.name.toLowerCase().includes(lower)
                    || (row.description?.toLowerCase().includes(lower) ?? false),
                );
            }

            return { workflows: rows, ignored_tags_filter: args.tags ?? [] };
        },
    },
    {
        name: 'fetch_url',
        description: getDescription('fetch_url'),
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            properties: {
                url: { type: 'string' },
                method: { enum: ['GET'] },
                headers: { type: 'object' },
                timeout_seconds: { type: 'number' },
            },
            required: ['url'],
        },
        parseArgs: (args) => {
            const parsed = parseStrictObject(args, ['url', 'method', 'headers', 'timeout_seconds'], 'fetch_url');
            if (!parsed.ok) return parsed;

            const url = parsed.value['url'];
            const method = parsed.value['method'];
            const headers = parsed.value['headers'];
            const timeout = parsed.value['timeout_seconds'];

            if (typeof url !== 'string' || url.trim().length === 0) {
                return invalidArgs('fetch_url', 'url is required and must be a non-empty string');
            }
            if (method !== undefined && method !== 'GET') {
                return invalidArgs('fetch_url', 'method must be GET for fetch_url');
            }
            if (!isStringRecord(headers)) {
                return invalidArgs('fetch_url', 'headers must be an object of string:string');
            }
            if (timeout !== undefined && (!Number.isFinite(timeout) || Number(timeout) < 1 || Number(timeout) > TOOL_TIMEOUT_MAX_SECONDS)) {
                return invalidArgs('fetch_url', `timeout_seconds must be between 1 and ${TOOL_TIMEOUT_MAX_SECONDS}`);
            }

            return {
                ok: true,
                value: {
                    url: url.trim(),
                    method: 'GET',
                    headers: headers as Record<string, string> | undefined,
                    timeout_seconds: (Number(timeout) || 30),
                } as FetchUrlArgs,
            };
        },
        authorize: async (runtime, args) => authorizeUrl(runtime, args.url),
        execute: async (_runtime, args) => {
            const body = await runHttpRequest({
                endpoint: args.url,
                method: 'GET',
                headers: args.headers,
                timeoutSeconds: args.timeout_seconds ?? 30,
                maxResponseBytes: CALL_REST_RESPONSE_MAX_BYTES,
            });

            return body;
        },
    },
    {
        name: 'call_rest_api',
        description: getDescription('call_rest_api'),
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            properties: {
                endpoint: { type: 'string' },
                method: { enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] },
                headers: { type: 'object' },
                query_params: { type: 'object' },
                body: { type: 'object' },
                auth_key: { type: 'string' },
                timeout_seconds: { type: 'number' },
            },
            required: ['endpoint'],
        },
        parseArgs: (args) => {
            const parsed = parseStrictObject(
                args,
                ['endpoint', 'method', 'headers', 'query_params', 'body', 'auth_key', 'timeout_seconds'],
                'call_rest_api',
            );
            if (!parsed.ok) return parsed;

            const endpoint = parsed.value['endpoint'];
            const method = parsed.value['method'];
            const headers = parsed.value['headers'];
            const queryParams = parsed.value['query_params'];
            const body = parsed.value['body'];
            const authKey = parsed.value['auth_key'];
            const timeout = parsed.value['timeout_seconds'];

            if (typeof endpoint !== 'string' || endpoint.trim().length === 0) {
                return invalidArgs('call_rest_api', 'endpoint is required and must be a non-empty string');
            }
            const allowedMethods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
            if (method !== undefined && (typeof method !== 'string' || !allowedMethods.includes(method))) {
                return invalidArgs('call_rest_api', `method must be one of ${allowedMethods.join(', ')}`);
            }
            if (!isStringRecord(headers)) {
                return invalidArgs('call_rest_api', 'headers must be an object of string:string');
            }
            if (!isPrimitiveRecord(queryParams)) {
                return invalidArgs('call_rest_api', 'query_params must be an object of primitive values');
            }
            if (body !== undefined && !isPlainObject(body)) {
                return invalidArgs('call_rest_api', 'body must be an object');
            }
            if (authKey !== undefined && typeof authKey !== 'string') {
                return invalidArgs('call_rest_api', 'auth_key must be a string');
            }
            if (timeout !== undefined && (!Number.isFinite(timeout) || Number(timeout) < 1 || Number(timeout) > TOOL_TIMEOUT_MAX_SECONDS)) {
                return invalidArgs('call_rest_api', `timeout_seconds must be between 1 and ${TOOL_TIMEOUT_MAX_SECONDS}`);
            }

            return {
                ok: true,
                value: {
                    endpoint: endpoint.trim(),
                    method: (method as CallRestApiArgs['method']) ?? 'GET',
                    headers: headers as Record<string, string> | undefined,
                    query_params: queryParams as Record<string, string | number | boolean> | undefined,
                    body: body as Record<string, unknown> | undefined,
                    auth_key: authKey as string | undefined,
                    timeout_seconds: Number(timeout) || 30,
                } as CallRestApiArgs,
            };
        },
        authorize: async (runtime, args) => {
            const urlResult = authorizeUrl(runtime, args.endpoint);
            if (!urlResult.ok) return urlResult;

            if (args.auth_key) {
                return {
                    ok: false,
                    error: {
                        code: 'AUTH_KEY_NOT_AVAILABLE',
                        message: 'auth_key references require secrets-vault integration and are not available in this phase',
                    },
                };
            }

            const hasAuthHeader = Object.keys(args.headers ?? {}).some((header) => header.toLowerCase() === 'authorization');
            if (hasAuthHeader) {
                return {
                    ok: false,
                    error: {
                        code: 'AUTH_HEADER_NOT_ALLOWED',
                        message: 'Raw Authorization headers are not allowed; use auth_key once secrets integration is available',
                    },
                };
            }

            return { ok: true };
        },
        execute: async (_runtime, args) => {
            const requestSize = byteSize(args.body ? JSON.stringify(args.body) : '');
            if (requestSize > CALL_REST_REQUEST_MAX_BYTES) {
                throw new Error(`request body exceeds max size of ${CALL_REST_REQUEST_MAX_BYTES} bytes`);
            }

            const result = await runHttpRequest({
                endpoint: args.endpoint,
                method: args.method ?? 'GET',
                headers: args.headers,
                query: args.query_params,
                body: args.body,
                timeoutSeconds: args.timeout_seconds ?? 30,
                maxResponseBytes: CALL_REST_RESPONSE_MAX_BYTES,
            });

            return result;
        },
    },
    {
        name: 'trigger_workflow',
        description: getDescription('trigger_workflow'),
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            required: ['workflow_id'],
            properties: {
                workflow_id: { type: 'string' },
                trigger_type: { enum: ['immediate', 'scheduled', 'conditional'] },
                delay_seconds: { type: 'number' },
                condition: { type: 'string' },
                input_data: { type: 'object' },
                wait_for_completion: { type: 'boolean' },
                timeout_seconds: { type: 'number' },
            },
        },
        parseArgs: (args) => {
            const parsed = parseStrictObject(
                args,
                ['workflow_id', 'trigger_type', 'delay_seconds', 'condition', 'input_data', 'wait_for_completion', 'timeout_seconds'],
                'trigger_workflow',
            );
            if (!parsed.ok) return parsed;

            const workflowId = parsed.value['workflow_id'];
            if (typeof workflowId !== 'string' || workflowId.trim().length < 10) {
                return invalidArgs('trigger_workflow', 'workflow_id must be a valid workflow id string');
            }

            const triggerType = parsed.value['trigger_type'];
            if (triggerType !== undefined && !['immediate', 'scheduled', 'conditional'].includes(String(triggerType))) {
                return invalidArgs('trigger_workflow', 'trigger_type must be immediate, scheduled, or conditional');
            }

            const delaySeconds = parsed.value['delay_seconds'];
            if (delaySeconds !== undefined && (!Number.isInteger(delaySeconds) || Number(delaySeconds) < 0 || Number(delaySeconds) > 900)) {
                return invalidArgs('trigger_workflow', 'delay_seconds must be an integer between 0 and 900');
            }

            const condition = parsed.value['condition'];
            if (condition !== undefined && typeof condition !== 'string') {
                return invalidArgs('trigger_workflow', 'condition must be a string');
            }

            const inputData = parsed.value['input_data'];
            if (inputData !== undefined && !isPlainObject(inputData)) {
                return invalidArgs('trigger_workflow', 'input_data must be an object');
            }

            const wait = parsed.value['wait_for_completion'];
            if (wait !== undefined && typeof wait !== 'boolean') {
                return invalidArgs('trigger_workflow', 'wait_for_completion must be a boolean');
            }

            const timeoutSeconds = parsed.value['timeout_seconds'];
            if (timeoutSeconds !== undefined && (!Number.isInteger(timeoutSeconds) || Number(timeoutSeconds) < 1 || Number(timeoutSeconds) > 600)) {
                return invalidArgs('trigger_workflow', 'timeout_seconds must be an integer between 1 and 600');
            }

            return {
                ok: true,
                value: {
                    workflow_id: workflowId,
                    trigger_type: (triggerType as TriggerWorkflowArgs['trigger_type']) ?? 'immediate',
                    delay_seconds: delaySeconds as number | undefined,
                    condition: condition as string | undefined,
                    input_data: inputData as Record<string, unknown> | undefined,
                    wait_for_completion: (wait as boolean | undefined) ?? false,
                    timeout_seconds: timeoutSeconds as number | undefined,
                } as TriggerWorkflowArgs,
            };
        },
        authorize: async (runtime, args) => {
            const base = await requireTenantRuntime(runtime);
            if (!base.ok) return base;

            const [workflow] = await runtime.tenantDb
                .select({ id: tenantSchema.workflows.id })
                .from(tenantSchema.workflows)
                .where(eq(tenantSchema.workflows.id, args.workflow_id))
                .limit(1);

            if (!workflow) {
                return {
                    ok: false,
                    error: {
                        code: 'WORKFLOW_NOT_FOUND',
                        message: `workflow ${args.workflow_id} was not found for this tenant`,
                    },
                };
            }

            return { ok: true };
        },
        execute: async (runtime, args) => {
            if (args.trigger_type === 'conditional') {
                const condition = (args.condition ?? '').trim().toLowerCase();
                const shouldTrigger = condition === 'true' || condition === '1';
                if (!shouldTrigger) {
                    return {
                        workflow_id: args.workflow_id,
                        status: 'skipped',
                        reason: 'conditional trigger condition evaluated to false',
                    };
                }
            }

            const [version] = await runtime.tenantDb
                .select()
                .from(tenantSchema.workflowVersions)
                .where(
                    and(
                        eq(tenantSchema.workflowVersions.workflowId, args.workflow_id),
                        eq(tenantSchema.workflowVersions.isPublished, true),
                    ),
                )
                .orderBy(desc(tenantSchema.workflowVersions.version))
                .limit(1);

            if (!version) {
                return {
                    workflow_id: args.workflow_id,
                    status: 'failed',
                    reason: 'No published workflow version found',
                };
            }

            const dag = version.dag as { steps?: Array<{ id: string; type: string; dependsOn?: string[]; maxAttempts?: number }> };
            const rootSteps = (dag.steps ?? []).filter((step) => !Array.isArray(step.dependsOn) || step.dependsOn.length === 0);

            const [run] = await runtime.tenantDb
                .insert(tenantSchema.workflowRuns)
                .values({
                    workflowId: args.workflow_id,
                    versionId: version.id,
                    status: 'pending',
                    triggerType: 'api',
                    triggerPayload: args.input_data ?? {},
                    context: { trigger: args.input_data ?? {} },
                })
                .returning();

            if (rootSteps.length === 0) {
                return {
                    workflow_id: args.workflow_id,
                    run_id: run?.id,
                    status: 'failed',
                    reason: 'Workflow has no root steps to enqueue',
                };
            }

            await runtime.tenantDb.insert(tenantSchema.workflowStepRuns).values(
                rootSteps.map((step) => ({
                    runId: run!.id,
                    stepKey: step.id,
                    stepType: step.type,
                    status: 'queued' as const,
                    maxAttempts: step.maxAttempts ?? 3,
                })),
            );

            const delaySeconds = args.trigger_type === 'scheduled' ? (args.delay_seconds ?? 0) : undefined;

            await runtime.enqueueMessages(
                rootSteps.map((step) => ({
                    tenantId: runtime.tenantId,
                    workflowRunId: run!.id,
                    stepKey: step.id,
                    stepType: step.type,
                    attempt: 1,
                    context: { trigger: args.input_data ?? {} },
                    ...(delaySeconds !== undefined ? { delaySeconds } : {}),
                })),
            );

            return {
                workflow_id: args.workflow_id,
                run_id: run?.id,
                status: args.wait_for_completion ? 'queued_wait_not_supported' : 'queued',
            };
        },
    },
    {
        name: 'schedule_followup',
        description: getDescription('schedule_followup'),
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            required: ['delay_seconds'],
            properties: {
                delay_seconds: { type: 'number' },
                step_key: { type: 'string' },
                workflow_id: { type: 'string' },
                payload: { type: 'object' },
            },
        },
        parseArgs: (args) => {
            const parsed = parseStrictObject(args, ['delay_seconds', 'step_key', 'workflow_id', 'payload'], 'schedule_followup');
            if (!parsed.ok) return parsed;

            const delay = parsed.value['delay_seconds'];
            const stepKey = parsed.value['step_key'];
            const workflowId = parsed.value['workflow_id'];
            const payload = parsed.value['payload'];

            if (!Number.isInteger(delay) || Number(delay) < 1 || Number(delay) > 900) {
                return invalidArgs('schedule_followup', 'delay_seconds must be an integer between 1 and 900');
            }
            if (stepKey !== undefined && typeof stepKey !== 'string') {
                return invalidArgs('schedule_followup', 'step_key must be a string');
            }
            if (workflowId !== undefined && typeof workflowId !== 'string') {
                return invalidArgs('schedule_followup', 'workflow_id must be a string');
            }
            if (payload !== undefined && !isPlainObject(payload)) {
                return invalidArgs('schedule_followup', 'payload must be an object');
            }

            return {
                ok: true,
                value: {
                    delay_seconds: delay as number,
                    step_key: stepKey as string | undefined,
                    workflow_id: workflowId as string | undefined,
                    payload: payload as Record<string, unknown> | undefined,
                } as ScheduleFollowupArgs,
            };
        },
        authorize: async (runtime) => requireTenantRuntime(runtime),
        execute: async (runtime, args) => {
            await runtime.enqueueMessages([
                {
                    tenantId: runtime.tenantId,
                    workflowRunId: runtime.workflowRunId,
                    stepKey: args.step_key ?? runtime.stepKey,
                    stepType: runtime.stepType,
                    attempt: 1,
                    context: args.payload ? { ...runtime.context, followup: args.payload } : runtime.context,
                    delaySeconds: args.delay_seconds,
                },
            ]);

            return {
                schedule_id: `${runtime.workflowRunId}:${args.step_key ?? runtime.stepKey}:${Date.now()}`,
                status: 'scheduled',
                delay_seconds: args.delay_seconds,
            };
        },
    },
    {
        name: 'request_approval',
        description: getDescription('request_approval'),
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            required: ['title', 'approvers'],
            properties: {
                title: { type: 'string' },
                description: { type: 'string' },
                approvers: { type: 'array', items: { type: 'string' } },
                timeout_seconds: { type: 'number' },
            },
        },
        parseArgs: (args) => {
            const parsed = parseStrictObject(args, ['title', 'description', 'approvers', 'timeout_seconds'], 'request_approval');
            if (!parsed.ok) return parsed;

            const title = parsed.value['title'];
            const description = parsed.value['description'];
            const approvers = parsed.value['approvers'];
            const timeout = parsed.value['timeout_seconds'];

            if (typeof title !== 'string' || title.trim().length === 0) {
                return invalidArgs('request_approval', 'title is required');
            }
            if (description !== undefined && typeof description !== 'string') {
                return invalidArgs('request_approval', 'description must be a string');
            }
            if (!Array.isArray(approvers) || approvers.length === 0 || approvers.some((value) => typeof value !== 'string' || value.trim().length === 0)) {
                return invalidArgs('request_approval', 'approvers must be a non-empty array of strings');
            }
            if (timeout !== undefined && (!Number.isInteger(timeout) || Number(timeout) < 60 || Number(timeout) > 86_400)) {
                return invalidArgs('request_approval', 'timeout_seconds must be an integer between 60 and 86400');
            }

            return {
                ok: true,
                value: {
                    title,
                    description: description as string | undefined,
                    approvers: approvers as string[],
                    timeout_seconds: timeout as number | undefined,
                } as RequestApprovalArgs,
            };
        },
        authorize: async (runtime) => requireTenantRuntime(runtime),
        execute: async (_runtime, args) => ({
            approval_id: `approval_${Date.now()}`,
            decision: 'pending',
            approvers: args.approvers,
            timeout_seconds: args.timeout_seconds ?? 3600,
            note: 'Approval workflow integration is pending; this request is logged as pending only.',
        }),
    },
    {
        name: 'send_email_sms',
        description: getDescription('send_email_sms'),
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            required: ['channel', 'to', 'message'],
            properties: {
                channel: { enum: ['email', 'sms'] },
                to: { type: 'string' },
                message: { type: 'string' },
            },
        },
        parseArgs: (args) => {
            const parsed = parseStrictObject(args, ['channel', 'to', 'message'], 'send_email_sms');
            if (!parsed.ok) return parsed;

            const channel = parsed.value['channel'];
            const to = parsed.value['to'];
            const message = parsed.value['message'];

            if (channel !== 'email' && channel !== 'sms') {
                return invalidArgs('send_email_sms', 'channel must be email or sms');
            }
            if (typeof to !== 'string' || to.trim().length === 0) {
                return invalidArgs('send_email_sms', 'to is required');
            }
            if (typeof message !== 'string' || message.trim().length === 0) {
                return invalidArgs('send_email_sms', 'message is required');
            }

            return {
                ok: true,
                value: {
                    channel,
                    to,
                    message,
                } as SendEmailSmsArgs,
            };
        },
        authorize: async (runtime) => requireTenantRuntime(runtime),
        execute: async (_runtime, args) => ({
            status: 'queued_not_implemented',
            channel: args.channel,
            to: args.to,
            note: 'Messaging tool is registered but provider dispatch integration is pending.',
        }),
    },
];

const toolMap = new Map<AIAgentToolName, GenericToolDefinition>(
    definitions.map((definition) => [definition.name, definition]),
);

export function getToolRegistry(): GenericToolDefinition[] {
    return definitions;
}

export function getToolDefinition(name: string): GenericToolDefinition | undefined {
    return toolMap.get(name as AIAgentToolName);
}

function getDescription(name: AIAgentToolName): string {
    return AI_AGENT_TOOL_CATALOG.find((tool) => tool.name === name)?.description ?? name;
}

function parseStrictEmptyObject(args: unknown, toolName: string): ParseResult<unknown> {
    const parsed = parseStrictObject(args, [], toolName);
    if (!parsed.ok) return parsed;
    return { ok: true, value: {} };
}

function parseStrictObject(args: unknown, allowedKeys: string[], toolName: string): ParseResult<Record<string, unknown>> {
    if (args === undefined || args === null) {
        return { ok: true, value: {} };
    }

    if (!isPlainObject(args)) {
        return invalidArgs(toolName, 'arguments must be an object');
    }

    const entries = Object.keys(args);
    const unknownKey = entries.find((key) => !allowedKeys.includes(key));
    if (unknownKey) {
        return invalidArgs(toolName, `unknown argument: ${unknownKey}`);
    }

    return { ok: true, value: args };
}

function invalidArgs(toolName: string, message: string): ParseResult<never> {
    return {
        ok: false,
        error: {
            code: 'INVALID_TOOL_ARGS',
            message: `${toolName}: ${message}`,
        },
    };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isStringRecord(value: unknown): value is Record<string, string> {
    if (value === undefined) return true;
    if (!isPlainObject(value)) return false;
    return Object.values(value).every((entry) => typeof entry === 'string');
}

function isPrimitiveRecord(value: unknown): value is Record<string, string | number | boolean> {
    if (value === undefined) return true;
    if (!isPlainObject(value)) return false;
    return Object.values(value).every((entry) => {
        const type = typeof entry;
        return type === 'string' || type === 'number' || type === 'boolean';
    });
}

async function runHttpRequest(options: {
    endpoint: string;
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    headers?: Record<string, string>;
    query?: Record<string, string | number | boolean>;
    body?: Record<string, unknown>;
    timeoutSeconds: number;
    maxResponseBytes: number;
}): Promise<Record<string, unknown>> {
    const url = new URL(options.endpoint);
    if (options.query) {
        for (const [key, value] of Object.entries(options.query)) {
            url.searchParams.set(key, String(value));
        }
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutSeconds * 1000);

    try {
        const response = await fetch(url.toString(), {
            method: options.method,
            headers: {
                ...(options.headers ?? {}),
                ...(options.body ? { 'Content-Type': 'application/json' } : {}),
            },
            body: options.body ? JSON.stringify(options.body) : undefined,
            signal: controller.signal,
        });

        const text = await response.text();
        const size = byteSize(text);
        if (size > options.maxResponseBytes) {
            throw new Error(`response exceeds max size of ${options.maxResponseBytes} bytes`);
        }

        let parsed: unknown = text;
        try {
            parsed = text ? JSON.parse(text) : null;
        } catch {
            parsed = text;
        }

        return {
            status: response.status,
            headers: Object.fromEntries(response.headers.entries()),
            body: parsed,
        };
    } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') {
            throw new Error(`request timed out after ${options.timeoutSeconds}s`);
        }
        throw error;
    } finally {
        clearTimeout(timeout);
    }
}

async function requireTenantRuntime(runtime: ToolExecutionRuntime): Promise<AuthorizeResult> {
    if (!runtime.tenantId || !runtime.workflowRunId) {
        return {
            ok: false,
            error: {
                code: 'UNAUTHORIZED_TOOL_ACCESS',
                message: 'Missing tenant-scoped runtime context',
            },
        };
    }

    const [run] = await runtime.tenantDb
        .select({ id: tenantSchema.workflowRuns.id })
        .from(tenantSchema.workflowRuns)
        .where(eq(tenantSchema.workflowRuns.id, runtime.workflowRunId))
        .limit(1);

    if (!run) {
        return {
            ok: false,
            error: {
                code: 'UNAUTHORIZED_TOOL_ACCESS',
                message: 'Workflow run not found for tenant context',
            },
        };
    }

    return { ok: true };
}

function authorizeUrl(runtime: ToolExecutionRuntime, rawUrl: string): AuthorizeResult {
    let url: URL;
    try {
        url = new URL(rawUrl);
    } catch {
        return {
            ok: false,
            error: {
                code: 'INVALID_TOOL_ARGS',
                message: 'Invalid URL',
            },
        };
    }

    const protocol = url.protocol.toLowerCase();
    if (protocol !== 'http:' && protocol !== 'https:') {
        return {
            ok: false,
            error: {
                code: 'UNSAFE_URL',
                message: 'Only http and https protocols are allowed',
            },
        };
    }

    const hostname = url.hostname.toLowerCase();
    if (isDisallowedHost(hostname)) {
        return {
            ok: false,
            error: {
                code: 'UNSAFE_URL',
                message: `Host is not allowed: ${hostname}`,
            },
        };
    }

    if (runtime.allowedOutboundDomains.length > 0 && !runtime.allowedOutboundDomains.includes(hostname)) {
        return {
            ok: false,
            error: {
                code: 'OUTBOUND_DOMAIN_NOT_ALLOWED',
                message: `Domain not in allowlist: ${hostname}`,
            },
        };
    }

    return { ok: true };
}

function isDisallowedHost(hostname: string): boolean {
    if (
        hostname === 'localhost'
        || hostname === '127.0.0.1'
        || hostname === '::1'
        || hostname.endsWith('.local')
    ) {
        return true;
    }

    // Reject basic private IPv4 ranges.
    if (/^10\./.test(hostname) || /^192\.168\./.test(hostname) || /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(hostname)) {
        return true;
    }

    return false;
}

function byteSize(value: string): number {
    return Buffer.byteLength(value, 'utf8');
}
