import { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient } from '#/lib/api/core/client';
import type { WorkflowRun, RunStatus } from '#/lib/api/types/contracts';

const DEFAULT_PAGE_SIZE = 20;
const DEFAULT_POLL_INTERVAL_MS = 5000;

export const ACTIVE_STATUSES: ReadonlySet<RunStatus> = new Set(['pending', 'running']);

type UseWorkflowRunsOptions = {
    /** Page size for server-side pagination. Defaults to 20. */
    pageSize?: number;
    /**
     * Poll interval in ms for refreshing the current page. Polling only runs
     * when the visible page contains at least one non-terminal run
     * (`pending` or `running`). Set to `0` to disable. Defaults to 5000.
     */
    pollIntervalMs?: number;
};

type UseWorkflowRunsResult = {
    runs: WorkflowRun[];
    loading: boolean;
    loadingMore: boolean;
    error: string | null;
    hasMore: boolean;
    refetch: () => Promise<void>;
    loadMore: () => Promise<void>;
};

export function useWorkflowRuns(
    workflowId: string,
    options: UseWorkflowRunsOptions = {},
): UseWorkflowRunsResult {
    const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
    const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;

    const [runs, setRuns] = useState<WorkflowRun[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [hasMore, setHasMore] = useState(false);

    // Guard against races between refetch / loadMore / polling.
    const requestIdRef = useRef(0);
    const runsLengthRef = useRef(0);
    runsLengthRef.current = runs.length;

    const loadPage = useCallback(
        async (offset: number, append: boolean, silent: boolean) => {
            const requestId = ++requestIdRef.current;
            if (!silent) {
                if (append) setLoadingMore(true);
                else setLoading(true);
            }
            if (!silent) setError(null);

            try {
                const result = await apiClient.listRuns(workflowId, {
                    limit: pageSize,
                    offset,
                });
                if (requestIdRef.current !== requestId) return;
                if (append) {
                    setRuns((prev) => [...prev, ...result.runs]);
                } else {
                    setRuns(result.runs);
                }
                setHasMore(result.runs.length === pageSize);
            } catch {
                if (requestIdRef.current !== requestId) return;
                if (!silent) {
                    setError(
                        append
                            ? 'Unable to load more runs right now.'
                            : 'Unable to load run history right now.',
                    );
                }
            } finally {
                if (requestIdRef.current === requestId && !silent) {
                    if (append) setLoadingMore(false);
                    else setLoading(false);
                }
            }
        },
        [pageSize, workflowId],
    );

    const refetch = useCallback(async () => {
        if (!workflowId) {
            setRuns([]);
            setLoading(false);
            setError('Workflow ID is required.');
            return;
        }
        await loadPage(0, false, false);
    }, [loadPage, workflowId]);

    const loadMore = useCallback(async () => {
        if (loadingMore || !hasMore || !workflowId) return;
        await loadPage(runsLengthRef.current, true, false);
    }, [hasMore, loadPage, loadingMore, workflowId]);

    useEffect(() => {
        void refetch();
    }, [refetch]);

    // Live-refresh the currently visible runs while any of them are in a
    // non-terminal state. Silent (no loading flicker), stops automatically once
    // everything settles.
    useEffect(() => {
        if (pollIntervalMs <= 0) return;
        const hasActive = runs.some((r) => ACTIVE_STATUSES.has(r.status));
        if (!hasActive) return;

        const id = window.setInterval(() => {
            void loadPage(0, false, true);
        }, pollIntervalMs);
        return () => window.clearInterval(id);
    }, [loadPage, pollIntervalMs, runs]);

    return { runs, loading, loadingMore, error, hasMore, refetch, loadMore };
}
