import type { HttpClient } from '../core/http';
import type {
    ApiRequestOptions,
    Workflow,
    WorkflowVersion,
    WorkflowRun,
    WorkflowRunStep,
    WorkflowRunLog,
} from '../types/contracts';

type JsonRequester = Pick<HttpClient, 'requestJson'> | {
    requestJson<T>(path: string, options?: ApiRequestOptions): Promise<T>;
};

export class WorkflowsApi {
    constructor(private readonly http: JsonRequester) { }

    private normalizeVersion(raw: unknown): WorkflowVersion {
        const value = (raw ?? {}) as Record<string, unknown>;
        const status =
            typeof value.status === 'string'
                ? value.status
                : value.isPublished === true
                    ? 'published'
                    : 'draft';

        return {
            ...(value as unknown as WorkflowVersion),
            status: status as WorkflowVersion['status'],
            publishedAt:
                typeof value.publishedAt === 'string'
                    ? value.publishedAt
                    : value.isPublished === true && typeof value.updatedAt === 'string'
                        ? value.updatedAt
                        : undefined,
        };
    }

    private normalizeRun(raw: unknown): WorkflowRun {
        const value = (raw ?? {}) as Record<string, unknown>;
        return {
            ...(value as unknown as WorkflowRun),
            payload: value.payload ?? value.triggerPayload,
        };
    }

    private normalizeStep(raw: unknown): WorkflowRunStep {
        const value = (raw ?? {}) as Record<string, unknown>;
        const rawError = value.error;

        return {
            ...(value as unknown as WorkflowRunStep),
            stepId:
                typeof value.stepId === 'string'
                    ? value.stepId
                    : typeof value.stepKey === 'string'
                        ? value.stepKey
                        : '',
            error:
                typeof rawError === 'string'
                    ? rawError
                    : rawError == null
                        ? undefined
                        : JSON.stringify(rawError),
        };
    }

    private normalizeLog(raw: unknown): WorkflowRunLog {
        const value = (raw ?? {}) as Record<string, unknown>;
        return {
            ...(value as unknown as WorkflowRunLog),
            stepId:
                typeof value.stepId === 'string'
                    ? value.stepId
                    : typeof value.stepRunId === 'string'
                        ? value.stepRunId
                        : undefined,
            meta: value.meta ?? value.metadata,
        };
    }

    // Workflows
    listWorkflows(opts?: { limit?: number; offset?: number }): Promise<{ workflows: Workflow[] }> {
        const params = new URLSearchParams();
        if (opts?.limit != null) params.set('limit', String(opts.limit));
        if (opts?.offset != null) params.set('offset', String(opts.offset));
        const qs = params.toString();
        return this.http.requestJson(`/api/workflows${qs ? `?${qs}` : ''}`);
    }

    getWorkflow(workflowId: string): Promise<{ workflow: Workflow; versions: WorkflowVersion[] }> {
        return this.http
            .requestJson<{ workflow: Workflow; versions: unknown[] }>(`/api/workflows/${workflowId}`)
            .then((result) => ({
                workflow: result.workflow,
                versions: result.versions.map((version) => this.normalizeVersion(version)),
            }));
    }

    createWorkflow(body: { name: string; description?: string }): Promise<{ workflow: Workflow }> {
        return this.http.requestJson('/api/workflows', { method: 'POST', body });
    }

    updateWorkflow(
        workflowId: string,
        body: { name?: string; description?: string; status?: string },
    ): Promise<{ workflow: Workflow }> {
        return this.http.requestJson(`/api/workflows/${workflowId}`, { method: 'PUT', body });
    }

    deleteWorkflow(workflowId: string): Promise<{ workflow: Workflow }> {
        return this.http.requestJson(`/api/workflows/${workflowId}`, { method: 'DELETE' });
    }

    // Versions
    createVersion(workflowId: string, dag: unknown): Promise<{ version: WorkflowVersion }> {
        return this.http
            .requestJson<{ version: unknown }>(`/api/workflows/${workflowId}/versions`, {
                method: 'POST',
                body: { dag },
            })
            .then((result) => ({ version: this.normalizeVersion(result.version) }));
    }

    publishVersion(versionId: string): Promise<{ version: WorkflowVersion }> {
        return this.http
            .requestJson<{ version: unknown }>(`/api/workflows/versions/${versionId}/publish`, {
                method: 'PUT',
            })
            .then((result) => ({ version: this.normalizeVersion(result.version) }));
    }

    // Trigger
    triggerWorkflow(workflowId: string, body: { payload?: unknown; versionId?: string }): Promise<{ runId: string }> {
        return this.http
            .requestJson<{ runId?: string; workflowRunId?: string }>(`/api/workflows/${workflowId}/trigger`, {
                method: 'POST',
                body,
            })
            .then((result) => ({ runId: result.runId ?? result.workflowRunId ?? '' }));
    }

    // Runs
    listRuns(workflowId: string, opts?: { limit?: number; offset?: number }): Promise<{ runs: WorkflowRun[] }> {
        const params = new URLSearchParams();
        if (opts?.limit != null) params.set('limit', String(opts.limit));
        if (opts?.offset != null) params.set('offset', String(opts.offset));
        const qs = params.toString();
        return this.http
            .requestJson<{ runs: unknown[] }>(`/api/workflows/${workflowId}/runs${qs ? `?${qs}` : ''}`)
            .then((result) => ({ runs: result.runs.map((run) => this.normalizeRun(run)) }));
    }

    getRun(runId: string): Promise<{ run: WorkflowRun; steps: WorkflowRunStep[] }> {
        return this.http
            .requestJson<{ run: unknown; steps: unknown[] }>(`/api/workflows/runs/${runId}`)
            .then((result) => ({
                run: this.normalizeRun(result.run),
                steps: result.steps.map((step) => this.normalizeStep(step)),
            }));
    }

    getRunLogs(runId: string): Promise<{ logs: WorkflowRunLog[] }> {
        return this.http
            .requestJson<{ logs: unknown[] }>(`/api/workflows/runs/${runId}/logs`)
            .then((result) => ({ logs: result.logs.map((log) => this.normalizeLog(log)) }));
    }

    cancelRun(runId: string): Promise<{ run: WorkflowRun }> {
        return this.http
            .requestJson<{ run: unknown }>(`/api/workflows/runs/${runId}/cancel`, { method: 'POST' })
            .then((result) => ({ run: this.normalizeRun(result.run) }));
    }
}
