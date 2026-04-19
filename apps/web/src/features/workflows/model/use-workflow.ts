import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '#/lib/api/core/client';
import type { Workflow, WorkflowVersion } from '#/lib/api/types/contracts';

type UseWorkflowResult = {
    workflow: Workflow | null;
    versions: WorkflowVersion[];
    loading: boolean;
    error: string | null;
    refetch: () => Promise<void>;
};

export function useWorkflow(workflowId: string): UseWorkflowResult {
    const [workflow, setWorkflow] = useState<Workflow | null>(null);
    const [versions, setVersions] = useState<WorkflowVersion[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const refetch = useCallback(async () => {
        if (!workflowId) {
            setWorkflow(null);
            setVersions([]);
            setLoading(false);
            setError('Workflow ID is required.');
            return;
        }

        setLoading(true);
        setError(null);

        try {
            const result = await apiClient.getWorkflow(workflowId);
            setWorkflow(result.workflow);
            setVersions(result.versions);
        } catch {
            setError('Unable to load this workflow right now.');
        } finally {
            setLoading(false);
        }
    }, [workflowId]);

    useEffect(() => {
        void refetch();
    }, [refetch]);

    return { workflow, versions, loading, error, refetch };
}
