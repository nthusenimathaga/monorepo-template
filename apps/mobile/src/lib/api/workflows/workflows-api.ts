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

    // Workflows
    listWorkflows(opts?: { limit?: number; offset?: number }): Promise<{ workflows: Workflow[] }> {
        const params = new URLSearchParams();
        if (opts?.limit != null) params.set('limit', String(opts.limit));
        if (opts?.offset != null) params.set('offset', String(opts.offset));
        const qs = params.toString();
        return this.http.requestJson(`/api/workflows${qs ? `?${qs}` : ''}`);
    }

    getWorkflow(workflowId: string): Promise<{ workflow: Workflow; versions: WorkflowVersion[] }> {
        return this.http.requestJson(`/api/workflows/${workflowId}`);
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
        return this.http.requestJson(`/api/workflows/${workflowId}/versions`, { method: 'POST', body: { dag } });
    }

    publishVersion(versionId: string): Promise<{ version: WorkflowVersion }> {
        return this.http.requestJson(`/api/workflows/versions/${versionId}/publish`, { method: 'PUT' });
    }

    // Trigger
    triggerWorkflow(workflowId: string, body: { payload?: unknown; versionId?: string }): Promise<{ runId: string }> {
        return this.http.requestJson(`/api/workflows/${workflowId}/trigger`, { method: 'POST', body });
    }

    // Runs
    listRuns(workflowId: string, opts?: { limit?: number; offset?: number }): Promise<{ runs: WorkflowRun[] }> {
        const params = new URLSearchParams();
        if (opts?.limit != null) params.set('limit', String(opts.limit));
        if (opts?.offset != null) params.set('offset', String(opts.offset));
        const qs = params.toString();
        return this.http.requestJson(`/api/workflows/${workflowId}/runs${qs ? `?${qs}` : ''}`);
    }

    getRun(runId: string): Promise<{ run: WorkflowRun; steps: WorkflowRunStep[] }> {
        return this.http.requestJson(`/api/workflows/runs/${runId}`);
    }

    getRunLogs(runId: string): Promise<{ logs: WorkflowRunLog[] }> {
        return this.http.requestJson(`/api/workflows/runs/${runId}/logs`);
    }

    cancelRun(runId: string): Promise<{ run: WorkflowRun }> {
        return this.http.requestJson(`/api/workflows/runs/${runId}/cancel`, { method: 'POST' });
    }
}
