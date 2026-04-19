import { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient } from '#/lib/api/core/client';
import type {
    WorkflowRun,
    WorkflowRunStep,
    WorkflowRunLog,
    RunStatus,
} from '#/lib/api/types/contracts';

const DEFAULT_POLL_INTERVAL_MS = 3000;
const ACTIVE_STATUSES: ReadonlySet<RunStatus> = new Set(['pending', 'running']);

type UseWorkflowRunOptions = {
    /**
     * Poll interval in ms while the run is in a non-terminal state
     * (`pending` or `running`). Polling stops automatically once the run
     * reaches a terminal status. Set to `0` to disable. Defaults to 3000.
     */
    pollIntervalMs?: number;
};

type UseWorkflowRunResult = {
    run: WorkflowRun | null;
    steps: WorkflowRunStep[];
    logs: WorkflowRunLog[];
    loading: boolean;
    error: string | null;
    refetch: () => Promise<void>;
};

export function useWorkflowRun(
    runId: string,
    options: UseWorkflowRunOptions = {},
): UseWorkflowRunResult {
    const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;

    const [run, setRun] = useState<WorkflowRun | null>(null);
    const [steps, setSteps] = useState<WorkflowRunStep[]>([]);
    const [logs, setLogs] = useState<WorkflowRunLog[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const requestIdRef = useRef(0);

    const fetchOnce = useCallback(
        async (silent: boolean) => {
            if (!runId) {
                setRun(null);
                setSteps([]);
                setLogs([]);
                setLoading(false);
                setError('Run ID is required.');
                return;
            }

            const requestId = ++requestIdRef.current;
            if (!silent) {
                setLoading(true);
                setError(null);
            }

            try {
                const [runResult, logsResult] = await Promise.all([
                    apiClient.getRun(runId),
                    apiClient.getRunLogs(runId),
                ]);
                if (requestIdRef.current !== requestId) return;
                setRun(runResult.run);
                setSteps(runResult.steps);
                setLogs(logsResult.logs);
            } catch {
                if (requestIdRef.current !== requestId) return;
                if (!silent) {
                    setError('Unable to load this run right now.');
                }
            } finally {
                if (requestIdRef.current === requestId && !silent) {
                    setLoading(false);
                }
            }
        },
        [runId],
    );

    const refetch = useCallback(async () => {
        await fetchOnce(false);
    }, [fetchOnce]);

    useEffect(() => {
        void fetchOnce(false);
    }, [fetchOnce]);

    // Poll silently while the run is in a non-terminal state. Stops as soon
    // as the run reaches `completed`, `failed`, or `cancelled`.
    useEffect(() => {
        if (pollIntervalMs <= 0) return;
        if (!run) return;
        if (!ACTIVE_STATUSES.has(run.status)) return;

        const id = window.setInterval(() => {
            void fetchOnce(true);
        }, pollIntervalMs);
        return () => window.clearInterval(id);
    }, [fetchOnce, pollIntervalMs, run]);

    return { run, steps, logs, loading, error, refetch };
}
