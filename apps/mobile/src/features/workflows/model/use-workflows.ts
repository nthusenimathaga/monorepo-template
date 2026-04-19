import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../../lib/api/core/client';
import type { Workflow } from '../../lib/api/types/contracts';

type UseWorkflowsResult = {
    workflows: Workflow[];
    loading: boolean;
    error: string | null;
    refetch: () => Promise<void>;
};

export function useWorkflows(): UseWorkflowsResult {
    const [workflows, setWorkflows] = useState<Workflow[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const refetch = useCallback(async () => {
        setLoading(true);
        setError(null);

        try {
            const result = await apiClient.listWorkflows();
            setWorkflows(result.workflows);
        } catch {
            setError('Unable to load workflows right now.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void refetch();
    }, [refetch]);

    return { workflows, loading, error, refetch };
}
