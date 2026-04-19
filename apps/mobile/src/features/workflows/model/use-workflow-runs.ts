import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../../lib/api/core/client';
import type { WorkflowRun } from '../../lib/api/types/contracts';

type UseWorkflowRunsResult = {
    runs: WorkflowRun[];
    loading: boolean;
    error: string | null;
    refetch: () => Promise<void>;
};

export function useWorkflowRuns(workflowId: string): UseWorkflowRunsResult {
    const [runs, setRuns] = useState<WorkflowRun[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const refetch = useCallback(async () => {
        if (!workflowId) {
            setRuns([]);
            setLoading(false);
            setError('Workflow ID is required.');
            return;
        }

        setLoading(true);
        setError(null);

        try {
            const result = await apiClient.listRuns(workflowId);
            setRuns(result.runs);
        } catch {
            setError('Unable to load run history right now.');
        } finally {
            setLoading(false);
        }
    }, [workflowId]);

    useEffect(() => {
        void refetch();
    }, [refetch]);

    return { runs, loading, error, refetch };
}
