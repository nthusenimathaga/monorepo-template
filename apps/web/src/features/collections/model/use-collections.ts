import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '#/lib/api/core/client';
import type { Collection } from '#/lib/api/types/contracts';

interface UseCollectionsResult {
    collections: Collection[];
    loading: boolean;
    error: string | null;
    refetch: () => Promise<void>;
}

export function useCollections(): UseCollectionsResult {
    const [collections, setCollections] = useState<Collection[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const refetch = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const result = await apiClient.listCollections();
            setCollections(result.collections);
        } catch {
            setError('Unable to load collections right now.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void refetch();
    }, [refetch]);

    return { collections, loading, error, refetch };
}
