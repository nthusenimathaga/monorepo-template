import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '#/lib/api/core/client';
import type { TenantSecret } from '#/lib/api/types/contracts';

type UseSecretsResult = {
    secrets: TenantSecret[];
    loading: boolean;
    error: string | null;
    refetch: () => Promise<void>;
};

export function useSecrets(): UseSecretsResult {
    const [secrets, setSecrets] = useState<TenantSecret[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const refetch = useCallback(async () => {
        setLoading(true);
        setError(null);

        try {
            const result = await apiClient.listSecrets();
            setSecrets(result.secrets);
        } catch {
            setError('Unable to load integrations right now.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void refetch();
    }, [refetch]);

    return { secrets, loading, error, refetch };
}
