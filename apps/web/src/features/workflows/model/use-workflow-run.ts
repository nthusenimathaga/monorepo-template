import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '#/lib/api/core/client';
import type { WorkflowRun, WorkflowRunStep, WorkflowRunLog } from '#/lib/api/types/contracts';

type UseWorkflowRunResult = {
    run: WorkflowRun | null;
    steps: WorkflowRunStep[];
    logs: WorkflowRunLog[];
    loading: boolean;
    error: string | null;
    refetch: () => Promise<void>;
};

export function useWorkflowRun(runId: string): UseWorkflowRunResult {
    const [run, setRun] = useState<WorkflowRun | null>(null);
    const [steps, setSteps] = useState<WorkflowRunStep[]>([]);
    const [logs, setLogs] = useState<WorkflowRunLog[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const refetch = useCallback(async () => {
        if (!runId) {
            setRun(null);
            setSteps([]);
            setLogs([]);
            setLoading(false);
            setError('Run ID is required.');
            return;
        }

        setLoading(true);
        setError(null);

        try {
            const [runResult, logsResult] = await Promise.all([
                apiClient.getRun(runId),
                apiClient.getRunLogs(runId),
            ]);
            setRun(runResult.run);
            setSteps(runResult.steps);
            setLogs(logsResult.logs);
        } catch {
            setError('Unable to load this run right now.');
        } finally {
            setLoading(false);
        }
    }, [runId]);

    useEffect(() => {
        void refetch();
    }, [refetch]);

    return { run, steps, logs, loading, error, refetch };
}
