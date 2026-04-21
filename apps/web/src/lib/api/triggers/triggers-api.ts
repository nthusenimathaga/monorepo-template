import type { HttpClient } from '../core/http';
import type {
    ApiRequestOptions,
    WorkflowTrigger,
    WorkflowTriggerCreateInput,
    WorkflowTriggerUpdateInput,
} from '../types/contracts';

type JsonRequester =
    | Pick<HttpClient, 'requestJson'>
    | {
        requestJson<T>(path: string, options?: ApiRequestOptions): Promise<T>;
    };

export class TriggersApi {
    constructor(private readonly http: JsonRequester) { }

    listTriggers(opts?: {
        workflowId?: string;
        triggerType?: string;
    }): Promise<{ triggers: WorkflowTrigger[] }> {
        const q = new URLSearchParams();
        if (opts?.workflowId) q.set('workflowId', opts.workflowId);
        if (opts?.triggerType) q.set('triggerType', opts.triggerType);
        const query = q.toString();
        return this.http.requestJson(`/api/workflow-triggers${query ? `?${query}` : ''}`);
    }

    getTrigger(triggerId: string): Promise<{ trigger: WorkflowTrigger }> {
        return this.http.requestJson(`/api/workflow-triggers/${triggerId}`);
    }

    createTrigger(body: WorkflowTriggerCreateInput): Promise<{ trigger: WorkflowTrigger }> {
        return this.http.requestJson('/api/workflow-triggers', { method: 'POST', body });
    }

    updateTrigger(
        triggerId: string,
        body: WorkflowTriggerUpdateInput,
    ): Promise<{ trigger: WorkflowTrigger }> {
        return this.http.requestJson(`/api/workflow-triggers/${triggerId}`, {
            method: 'PATCH',
            body,
        });
    }

    deleteTrigger(triggerId: string): Promise<void> {
        return this.http.requestJson(`/api/workflow-triggers/${triggerId}`, { method: 'DELETE' });
    }
}
