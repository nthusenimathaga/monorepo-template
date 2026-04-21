import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '#/lib/api/core/client';
import type { WorkflowTrigger } from '#/lib/api/types/contracts';

interface UseWorkflowTriggersResult {
    triggers: WorkflowTrigger[];
    loading: boolean;
    error: string | null;
    refetch: () => Promise<void>;
}

export function useWorkflowTriggers(workflowId: string): UseWorkflowTriggersResult {
    const [triggers, setTriggers] = useState<WorkflowTrigger[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const refetch = useCallback(async () => {
        if (!workflowId) {
            setTriggers([]);
            setLoading(false);
            setError('Workflow ID is required.');
            return;
        }
        setLoading(true);
        setError(null);
        try {
            const result = await apiClient.listWorkflowTriggers({ workflowId });
            setTriggers(result.triggers);
        } catch {
            setError('Unable to load triggers right now.');
        } finally {
            setLoading(false);
        }
    }, [workflowId]);

    useEffect(() => {
        void refetch();
    }, [refetch]);

    return { triggers, loading, error, refetch };
}
