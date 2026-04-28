export interface ApiErrorPayload {
    error?: string;
    message?: string;
    code?: string;
    requestId?: string;
}

export interface ApiRequestOptions {
    method?: string;
    headers?: Record<string, string>;
    body?: unknown;
    signal?: AbortSignal;
}

export interface AuthUser {
    id: string;
    email: string;
    name?: string;
}

export interface TenantContext {
    tenantDbName: string;
    externalOrgId: string;
    name: string;
    role: string;
    /**
     * Permission grants the server has resolved for the current user in the
     * active tenant. May contain wildcards (`*` or `resource:*`). UI gating
     * should use the `usePermissions()` hook which understands wildcards.
     */
    permissions: string[];
}

export interface LoginInput {
    email: string;
    password: string;
}

export interface RegisterInput {
    email: string;
    password: string;
    name?: string;
    registrationCode?: string;
}

export interface ForgotPasswordInput {
    email: string;
}

export interface ResetPasswordInput {
    token: string;
    password: string;
}

export interface LoginResponse {
    user: AuthUser;
    accessToken: string;
    refreshToken: string;
    tenantContext: TenantContext;
}

export interface RegisterResponse extends LoginResponse { }

export interface RefreshResponse {
    accessToken: string;
    refreshToken: string;
    tenantContext: TenantContext;
}

export interface MeResponse {
    user: AuthUser;
    tenantContext: TenantContext;
}

export interface MessageResponse {
    message: string;
}

// --- Workflow types ---

export type WorkflowStatus = 'draft' | 'active' | 'archived';
export type WorkflowVersionStatus = 'draft' | 'published';
export type RunStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface Workflow {
    id: string;
    name: string;
    description?: string;
    status: WorkflowStatus;
    createdBy?: string;
    createdAt: string;
    updatedAt: string;
}

export interface WorkflowVersion {
    id: string;
    workflowId: string;
    version: number;
    dag: unknown; // DAG JSON - typed as unknown until you build the DAG editor
    status: WorkflowVersionStatus;
    publishedAt?: string;
    createdAt: string;
}

export interface WorkflowRun {
    id: string;
    workflowId: string;
    versionId: string;
    status: RunStatus;
    triggeredBy?: string;
    triggerType: string;
    payload?: unknown;
    output?: unknown;
    startedAt?: string;
    completedAt?: string;
    createdAt: string;
}

export interface WorkflowRunStep {
    id: string;
    runId: string;
    stepId: string;
    stepType: string;
    status: RunStatus;
    input?: unknown;
    output?: unknown;
    error?: string;
    startedAt?: string;
    completedAt?: string;
    attempt: number;
}

export interface WorkflowRunLog {
    id: string;
    runId: string;
    stepId?: string;
    level: string;
    message: string;
    meta?: unknown;
    createdAt: string;
}

// --- Secrets types ---

export interface TenantSecret {
    id: string;
    key: string;
    description?: string;
    createdAt: string;
    updatedAt: string;
}

export interface UpsertSecretInput {
    key: string;
    value: string;
    description?: string;
}

export interface SecretStepUsage {
    stepId: string;
    stepType: string;
    stepName: string;
    reason: string;
}

export interface SecretWorkflowUsage {
    workflowId: string;
    workflowName: string;
    versionId: string;
    version: number;
    steps: SecretStepUsage[];
}

export interface SecretUsageResponse {
    key: string;
    usages: SecretWorkflowUsage[];
}

// --- Collections / Fields / Records ---

export type FieldType = 'text' | 'number' | 'boolean' | 'datetime' | 'json';

export interface Collection {
    id: string;
    name: string;
    description?: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface Field {
    id: string;
    collectionId: string;
    name: string;
    type: FieldType;
    required: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface CollectionRecord {
    id: string;
    collectionId: string;
    values: Record<string, unknown>;
    createdAt: string;
    updatedAt: string;
}

export interface CreateCollectionInput {
    name: string;
    description?: string;
}

export interface UpdateCollectionInput {
    name?: string;
    description?: string | null;
}

export interface CreateFieldInput {
    name: string;
    type: FieldType;
    required?: boolean;
}

export interface UpdateFieldInput {
    name?: string;
    required?: boolean;
}

export interface CreateRecordInput {
    values?: Record<string, unknown>;
}

export interface UpdateRecordInput {
    values: Record<string, unknown>;
}

// --- Workflow Triggers (Phase 5 / UI Phase 3) ---

/**
 * The DB trigger_type enum includes a superset of what the create endpoint
 * accepts today — legacy/reserved values like `manual`, `api`, `scheduled`,
 * `whatsapp_message` may appear on existing rows. UI rendering tolerates
 * them; forms only create the subset validated by `createWorkflowTriggerSchema`.
 */
export type WorkflowTriggerType =
    | 'manual'
    | 'api'
    | 'scheduled'
    | 'webhook'
    | 'cron'
    | 'record_created'
    | 'record_updated'
    | 'whatsapp_message';

export type TriggerFilterOperator =
    | 'eq'
    | 'ne'
    | 'in'
    | 'gt'
    | 'gte'
    | 'lt'
    | 'lte'
    | 'contains'
    | 'exists';

export interface TriggerFilterRule {
    field: string;
    op: TriggerFilterOperator;
    value?: unknown;
}

export interface TriggerFilter {
    match: 'all' | 'any';
    rules: TriggerFilterRule[];
}

export interface WorkflowTrigger {
    id: string;
    workflowId: string;
    triggerType: WorkflowTriggerType;
    isEnabled: boolean;
    scheduleExpression: string | null;
    eventbridgeScheduleName: string | null;
    collectionId: string | null;
    fieldFilter: TriggerFilter | null;
    webhookPath: string | null;
    secretKeyRef: string | null;
    createdAt: string;
    updatedAt: string;
}

/**
 * Mirrors `createWorkflowTriggerSchema` from `@neon-monorepo/workflow-contracts`.
 * Kept as a plain interface here to avoid dragging zod into the client bundle.
 */
export interface WorkflowTriggerCreateInput {
    workflowId: string;
    triggerType: 'cron' | 'webhook' | 'record_created' | 'record_updated';
    isEnabled?: boolean;
    scheduleExpression?: string;
    collectionId?: string;
    fieldFilter?: TriggerFilter;
    webhookPath?: string;
    secretKeyRef?: string;
}

export interface WorkflowTriggerUpdateInput {
    isEnabled?: boolean;
    scheduleExpression?: string;
    fieldFilter?: TriggerFilter | null;
    secretKeyRef?: string | null;
}

// --- Ops types (Phase 6 Dashboard) ---

export interface QueueDepth {
    approximate: number;
    inFlight: number;
    delayed: number;
}

export interface OpsQueueDepthResponse {
    primary: QueueDepth;
    dlq: QueueDepth | null;
}

export interface ReconciliationTotals {
    expected: number;
    actual: number;
    missing: number;
    orphaned: number;
    drifted: number;
}

export interface OpsSchedulerDriftResponse {
    missing: unknown[];
    orphaned: unknown[];
    drifted: unknown[];
    totals: ReconciliationTotals;
}

export type RunStatsWindow = '24h' | '7d' | '30d';

export interface RunsByStatus {
    total: number;
    pending: number;
    running: number;
    completed: number;
    failed: number;
    cancelled: number;
}

export interface TopFailingWorkflow {
    workflowId: string;
    failedCount: number;
}

export interface OpsRunStats {
    window: RunStatsWindow;
    runs: RunsByStatus;
    topFailing: TopFailingWorkflow[];
}

export interface OpsWorkflowCounts {
    total: number;
    draft: number;
    active: number;
    archived: number;
}

export interface OpsRateLimitHits {
    windowHours: number;
    count: number;
}

export interface OpsRunStatsResponse {
    runStats: OpsRunStats;
    workflowCounts: OpsWorkflowCounts;
    rateLimitHits: OpsRateLimitHits;
}


// --- Tenant settings (Phase 7) ---

export type WhatsappProvider = 'cloud_api' | 'infobip';
export type WhatsappChannelStatus = 'pending' | 'active' | 'disabled' | 'failed';

export interface WhatsappNumber {
    id: string;
    provider: WhatsappProvider;
    wabaId: string | null;
    phoneNumberId: string;
    displayNumber: string | null;
    verifiedName: string | null;
    qualityRating: string | null;
    status: WhatsappChannelStatus;
    lastError: string | null;
    lastSyncAt: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface AddWhatsappNumberInput {
    provider: WhatsappProvider;
    phoneNumberId: string;
    wabaId?: string;
    displayNumber?: string;
    verifiedName?: string;
    status?: WhatsappChannelStatus;
}

export interface MessagingRateLimitsResponse {
    messaging: {
        scope: string;
        limitPerWindow: number;
        windowMs: number;
        note: string;
    };
    overridable: boolean;
}

export interface TenantIntegrationsResponse {
    appUrl: string;
    whatsapp: {
        enabled: boolean;
        providers: {
            cloudApi: {
                enabled: boolean;
                verifyUrl: string;
                eventsUrl: string;
                graphVersion: string;
            };
            infobip: {
                enabled: boolean;
                webhookUrl: string;
            };
        };
    };
}
