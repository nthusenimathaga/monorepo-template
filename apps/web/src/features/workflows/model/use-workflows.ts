import { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient } from '#/lib/api/core/client';
import type { Workflow } from '#/lib/api/types/contracts';

const DEFAULT_PAGE_SIZE = 20;

type UseWorkflowsOptions = {
    /** Page size for server-side pagination. Defaults to 20. */
    pageSize?: number;
};

type UseWorkflowsResult = {
    workflows: Workflow[];
    loading: boolean;
    loadingMore: boolean;
    error: string | null;
    hasMore: boolean;
    refetch: () => Promise<void>;
    loadMore: () => Promise<void>;
};

export function useWorkflows(options: UseWorkflowsOptions = {}): UseWorkflowsResult {
    const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;

    const [workflows, setWorkflows] = useState<Workflow[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [hasMore, setHasMore] = useState(false);

    // Guard against stale responses when params change mid-flight.
    const requestIdRef = useRef(0);

    const refetch = useCallback(async () => {
        const requestId = ++requestIdRef.current;
        setLoading(true);
        setError(null);

        try {
            const result = await apiClient.listWorkflows({ limit: pageSize, offset: 0 });
            if (requestIdRef.current !== requestId) return;
            setWorkflows(result.workflows);
            setHasMore(result.workflows.length === pageSize);
        } catch {
            if (requestIdRef.current !== requestId) return;
            setError('Unable to load workflows right now.');
        } finally {
            if (requestIdRef.current === requestId) {
                setLoading(false);
            }
        }
    }, [pageSize]);

    const loadMore = useCallback(async () => {
        if (loadingMore || !hasMore) return;
        const requestId = ++requestIdRef.current;
        setLoadingMore(true);

        try {
            const result = await apiClient.listWorkflows({
                limit: pageSize,
                offset: workflows.length,
            });
            if (requestIdRef.current !== requestId) return;
            setWorkflows((prev) => [...prev, ...result.workflows]);
            setHasMore(result.workflows.length === pageSize);
        } catch {
            if (requestIdRef.current !== requestId) return;
            setError('Unable to load more workflows right now.');
        } finally {
            if (requestIdRef.current === requestId) {
                setLoadingMore(false);
            }
        }
    }, [hasMore, loadingMore, pageSize, workflows.length]);

    useEffect(() => {
        void refetch();
    }, [refetch]);

    return { workflows, loading, loadingMore, error, hasMore, refetch, loadMore };
}
