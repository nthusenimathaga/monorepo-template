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
