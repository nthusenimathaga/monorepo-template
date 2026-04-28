import { ApiError, resolveErrorMessage } from './errors';
import { AuthApi } from '../auth/auth-api';
import { WorkflowsApi } from '../workflows/workflows-api';
import { SecretsApi } from '../secrets/secrets-api';
import { CollectionsApi } from '../collections/collections-api';
import { TriggersApi } from '../triggers/triggers-api';
import { TenantSettingsApi } from '../settings/settings-api';
import { HttpClient, safeJson } from './http';
import type { TokenStore } from '../session/token-store';
import { webTokenStore } from '../session/token-store';
import type {
    ApiRequestOptions,
    AuthUser,
    AddWhatsappNumberInput,
    Collection,
    CollectionRecord,
    CreateCollectionInput,
    CreateFieldInput,
    CreateRecordInput,
    Field,
    ForgotPasswordInput,
    LoginInput,
    MessageResponse,
    MessagingRateLimitsResponse,
    RegisterInput,
    ResetPasswordInput,
    TenantIntegrationsResponse,
    TenantSecret,
    TenantContext,
    UpdateCollectionInput,
    UpdateFieldInput,
    UpdateRecordInput,
    UpsertSecretInput,
    SecretUsageResponse,
    WhatsappNumber,
    Workflow,
    WorkflowRun,
    WorkflowRunLog,
    WorkflowRunStep,
    WorkflowTrigger,
    WorkflowTriggerCreateInput,
    WorkflowTriggerUpdateInput,
    WorkflowVersion,
} from '../types/contracts';
import { env } from '#/config/env';

export class ApiClient {
    private readonly http: HttpClient;
    private readonly authApi: AuthApi;
    private readonly workflowsApi: WorkflowsApi;
    private readonly secretsApi: SecretsApi;
    private readonly collectionsApi: CollectionsApi;
    private readonly triggersApi: TriggersApi;
    private readonly tenantSettingsApi: TenantSettingsApi;
    private readonly tokenStore: TokenStore;

    private accessToken: string | null = null;
    private tenantContext: TenantContext | null = null;
    private refreshInFlight: Promise<boolean> | null = null;

    constructor(baseUrl: string, tokenStore: TokenStore) {
        this.http = new HttpClient(baseUrl);
        this.authApi = new AuthApi(this.http);
        const authorizedHttp = {
            requestJson: <T>(path: string, options?: ApiRequestOptions) => this.request<T>(path, options),
        };
        this.workflowsApi = new WorkflowsApi(authorizedHttp);
        this.secretsApi = new SecretsApi(authorizedHttp);
        this.collectionsApi = new CollectionsApi(authorizedHttp);
        this.triggersApi = new TriggersApi(authorizedHttp);
        this.tenantSettingsApi = new TenantSettingsApi(authorizedHttp);
        this.tokenStore = tokenStore;
    }

    async initializeSession(): Promise<boolean> {
        // For web: cookie is sent automatically. For other runtimes: stored token is used as fallback.
        return this.refreshAccessToken();
    }

    async register(input: RegisterInput): Promise<AuthUser> {
        const result = await this.authApi.register(input);
        this.accessToken = result.accessToken;
        this.tenantContext = result.tenantContext;
        await this.tokenStore.setRefreshToken(result.refreshToken);
        return result.user;
    }

    async login(input: LoginInput): Promise<AuthUser> {
        const result = await this.authApi.login(input);
        this.accessToken = result.accessToken;
        this.tenantContext = result.tenantContext;
        await this.tokenStore.setRefreshToken(result.refreshToken);
        return result.user;
    }

    async getMe(): Promise<AuthUser> {
        const token = this.accessToken;
        if (!token) {
            throw new ApiError(401, 'Not authenticated');
        }

        const result = await this.authApi.me(token);
        this.tenantContext = result.tenantContext;
        return result.user;
    }

    getTenantContext(): TenantContext | null {
        return this.tenantContext;
    }

    getAccessToken(): string | null {
        return this.accessToken;
    }

    async logout(): Promise<void> {
        const currentRefreshToken = await this.tokenStore.getRefreshToken();

        if (this.accessToken) {
            try {
                await this.authApi.logout(this.accessToken, currentRefreshToken || undefined);
            } catch {
                // Best effort: always clear local session even if server revoke fails.
            }
        }

        await this.clearLocalSession();
    }

    async logoutAll(): Promise<void> {
        if (this.accessToken) {
            try {
                await this.authApi.logoutAll(this.accessToken);
            } catch {
                // Best effort: always clear local session even if server revoke fails.
            }
        }

        await this.clearLocalSession();
    }

    async forgotPassword(input: ForgotPasswordInput): Promise<MessageResponse> {
        return this.authApi.forgotPassword(input);
    }

    async resetPassword(input: ResetPasswordInput): Promise<MessageResponse> {
        return this.authApi.resetPassword(input);
    }

    // Workflows
    async listWorkflows(opts?: { limit?: number; offset?: number }): Promise<{ workflows: Workflow[] }> {
        return this.workflowsApi.listWorkflows(opts);
    }

    async getWorkflow(workflowId: string): Promise<{ workflow: Workflow; versions: WorkflowVersion[] }> {
        return this.workflowsApi.getWorkflow(workflowId);
    }

    async createWorkflow(body: { name: string; description?: string }): Promise<{ workflow: Workflow }> {
        return this.workflowsApi.createWorkflow(body);
    }

    async updateWorkflow(
        workflowId: string,
        body: { name?: string; description?: string; status?: string },
    ): Promise<{ workflow: Workflow }> {
        return this.workflowsApi.updateWorkflow(workflowId, body);
    }

    async deleteWorkflow(workflowId: string): Promise<{ workflow: Workflow }> {
        return this.workflowsApi.deleteWorkflow(workflowId);
    }

    // Versions
    async createVersion(workflowId: string, dag: unknown): Promise<{ version: WorkflowVersion }> {
        return this.workflowsApi.createVersion(workflowId, dag);
    }

    async publishVersion(versionId: string): Promise<{ version: WorkflowVersion }> {
        return this.workflowsApi.publishVersion(versionId);
    }

    // Trigger
    async triggerWorkflow(workflowId: string, body: { payload?: unknown; versionId?: string }): Promise<{ runId: string }> {
        return this.workflowsApi.triggerWorkflow(workflowId, body);
    }

    // Runs
    async listRuns(workflowId: string, opts?: { limit?: number; offset?: number }): Promise<{ runs: WorkflowRun[] }> {
        return this.workflowsApi.listRuns(workflowId, opts);
    }

    async getRun(runId: string): Promise<{ run: WorkflowRun; steps: WorkflowRunStep[] }> {
        return this.workflowsApi.getRun(runId);
    }

    async getRunLogs(runId: string): Promise<{ logs: WorkflowRunLog[] }> {
        return this.workflowsApi.getRunLogs(runId);
    }

    async cancelRun(runId: string): Promise<{ run: WorkflowRun }> {
        return this.workflowsApi.cancelRun(runId);
    }

    // Secrets
    async listSecrets(): Promise<{ secrets: TenantSecret[] }> {
        return this.secretsApi.listSecrets();
    }

    async upsertSecret(body: UpsertSecretInput): Promise<{ secret: TenantSecret }> {
        return this.secretsApi.upsertSecret(body);
    }

    async deleteSecret(secretKey: string): Promise<MessageResponse> {
        return this.secretsApi.deleteSecret(secretKey);
    }

    async listSecretUsages(secretKey: string): Promise<SecretUsageResponse> {
        return this.secretsApi.listSecretUsages(secretKey);
    }

    // Collections
    async listCollections(opts?: { limit?: number; offset?: number }): Promise<{ collections: Collection[] }> {
        return this.collectionsApi.listCollections(opts);
    }

    async getCollection(collectionId: string): Promise<{ collection: Collection; fields: Field[] }> {
        return this.collectionsApi.getCollection(collectionId);
    }

    async createCollection(body: CreateCollectionInput): Promise<{ collection: Collection }> {
        return this.collectionsApi.createCollection(body);
    }

    async updateCollection(
        collectionId: string,
        body: UpdateCollectionInput,
    ): Promise<{ collection: Collection }> {
        return this.collectionsApi.updateCollection(collectionId, body);
    }

    async deleteCollection(collectionId: string): Promise<void> {
        return this.collectionsApi.deleteCollection(collectionId);
    }

    async listFields(collectionId: string): Promise<{ fields: Field[] }> {
        return this.collectionsApi.listFields(collectionId);
    }

    async createField(collectionId: string, body: CreateFieldInput): Promise<{ field: Field }> {
        return this.collectionsApi.createField(collectionId, body);
    }

    async updateField(
        collectionId: string,
        fieldId: string,
        body: UpdateFieldInput,
    ): Promise<{ field: Field }> {
        return this.collectionsApi.updateField(collectionId, fieldId, body);
    }

    async deleteField(collectionId: string, fieldId: string): Promise<void> {
        return this.collectionsApi.deleteField(collectionId, fieldId);
    }

    async listCollectionRecords(
        collectionId: string,
        opts?: { limit?: number; offset?: number },
    ): Promise<{ records: CollectionRecord[] }> {
        return this.collectionsApi.listRecords(collectionId, opts);
    }

    async createCollectionRecord(
        collectionId: string,
        body: CreateRecordInput,
    ): Promise<{ record: CollectionRecord }> {
        return this.collectionsApi.createRecord(collectionId, body);
    }

    async updateCollectionRecord(
        collectionId: string,
        recordId: string,
        body: UpdateRecordInput,
    ): Promise<{ record: CollectionRecord }> {
        return this.collectionsApi.updateRecord(collectionId, recordId, body);
    }

    async deleteCollectionRecord(
        collectionId: string,
        recordId: string,
    ): Promise<void> {
        return this.collectionsApi.deleteRecord(collectionId, recordId);
    }

    // Workflow Triggers
    async listWorkflowTriggers(opts?: {
        workflowId?: string;
        triggerType?: string;
    }): Promise<{ triggers: WorkflowTrigger[] }> {
        return this.triggersApi.listTriggers(opts);
    }

    async getWorkflowTrigger(triggerId: string): Promise<{ trigger: WorkflowTrigger }> {
        return this.triggersApi.getTrigger(triggerId);
    }

    async createWorkflowTrigger(
        body: WorkflowTriggerCreateInput,
    ): Promise<{ trigger: WorkflowTrigger }> {
        return this.triggersApi.createTrigger(body);
    }

    async updateWorkflowTrigger(
        triggerId: string,
        body: WorkflowTriggerUpdateInput,
    ): Promise<{ trigger: WorkflowTrigger }> {
        return this.triggersApi.updateTrigger(triggerId, body);
    }

    async deleteWorkflowTrigger(triggerId: string): Promise<void> {
        return this.triggersApi.deleteTrigger(triggerId);
    }

    // ---------------------------------------------------------------------------
    // Tenant settings (Phase 7)
    // ---------------------------------------------------------------------------

    async listWhatsappNumbers(): Promise<{ numbers: WhatsappNumber[] }> {
        return this.tenantSettingsApi.listWhatsappNumbers();
    }

    async addWhatsappNumber(body: AddWhatsappNumberInput): Promise<{ number: WhatsappNumber }> {
        return this.tenantSettingsApi.addWhatsappNumber(body);
    }

    async deleteWhatsappNumber(id: string): Promise<{ number: WhatsappNumber }> {
        return this.tenantSettingsApi.deleteWhatsappNumber(id);
    }

    async getMessagingRateLimits(): Promise<MessagingRateLimitsResponse> {
        return this.tenantSettingsApi.getRateLimits();
    }

    async getTenantIntegrations(): Promise<TenantIntegrationsResponse> {
        return this.tenantSettingsApi.getIntegrations();
    }

    // ---------------------------------------------------------------------------
    // Ops
    // ---------------------------------------------------------------------------

    async getOpsQueueDepth(): Promise<import('../types/contracts').OpsQueueDepthResponse> {
        return this.request('/api/ops/queue-depth');
    }

    async getOpsSchedulerDrift(): Promise<import('../types/contracts').OpsSchedulerDriftResponse> {
        return this.request('/api/ops/scheduler-drift');
    }

    async getOpsRunStats(
        window: import('../types/contracts').RunStatsWindow = '24h',
    ): Promise<import('../types/contracts').OpsRunStatsResponse> {
        return this.request(`/api/ops/run-stats?window=${window}`);
    }

    async request<T>(path: string, options?: ApiRequestOptions): Promise<T> {
        const first = await this.authorizedRaw(path, options);
        if (first.status !== 401) {
            return this.parseResponse<T>(first);
        }

        const refreshed = await this.refreshAccessToken();
        if (!refreshed) {
            throw new ApiError(401, 'Session expired');
        }

        const retry = await this.authorizedRaw(path, options);
        return this.parseResponse<T>(retry);
    }

    private async authorizedRaw(path: string, options?: ApiRequestOptions): Promise<Response> {
        const headers: Record<string, string> = {
            ...(options?.headers || {}),
        };

        if (this.accessToken) {
            headers.Authorization = `Bearer ${this.accessToken}`;
        }

        if (this.tenantContext?.externalOrgId && !headers['x-tenant-id']) {
            headers['x-tenant-id'] = this.tenantContext.externalOrgId;
        }

        return this.http.requestRaw(path, {
            ...options,
            headers,
        });
    }

    private async parseResponse<T>(response: Response): Promise<T> {
        const payload = await safeJson(response);

        if (!response.ok) {
            throw new ApiError(response.status, resolveErrorMessage(payload, 'Request failed'), payload);
        }

        return payload as T;
    }

    private async refreshAccessToken(): Promise<boolean> {
        if (!this.refreshInFlight) {
            this.refreshInFlight = this.refreshAccessTokenInternal().finally(() => {
                this.refreshInFlight = null;
            });
        }

        return this.refreshInFlight;
    }

    private async refreshAccessTokenInternal(): Promise<boolean> {
        // For web: tokenStore is a no-op — the browser sends the httpOnly refresh cookie automatically.
        // For other runtimes (e.g. mobile SSR): fall back to stored token if present.
        const storedToken = await this.tokenStore.getRefreshToken();

        try {
            const result = await this.authApi.refresh(storedToken ?? undefined);
            this.accessToken = result.accessToken;
            this.tenantContext = result.tenantContext;
            if (result.refreshToken) {
                await this.tokenStore.setRefreshToken(result.refreshToken);
            }
            return true;
        } catch {
            await this.clearLocalSession();
            return false;
        }
    }

    private async clearLocalSession(): Promise<void> {
        this.accessToken = null;
        this.tenantContext = null;
        await this.tokenStore.clearRefreshToken();
    }
}

export const apiClient = new ApiClient(env.apiBaseUrl, webTokenStore);
