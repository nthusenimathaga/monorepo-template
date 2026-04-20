import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '#/lib/api/core/client';
import type { Collection, Field } from '#/lib/api/types/contracts';

interface UseCollectionResult {
    collection: Collection | null;
    fields: Field[];
    loading: boolean;
    error: string | null;
    refetch: () => Promise<void>;
}

export function useCollection(collectionId: string | undefined): UseCollectionResult {
    const [collection, setCollection] = useState<Collection | null>(null);
    const [fields, setFields] = useState<Field[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const refetch = useCallback(async () => {
        if (!collectionId) return;
        setLoading(true);
        setError(null);
        try {
            const result = await apiClient.getCollection(collectionId);
            setCollection(result.collection);
            setFields(result.fields);
        } catch {
            setError('Unable to load this collection right now.');
        } finally {
            setLoading(false);
        }
    }, [collectionId]);

    useEffect(() => {
        void refetch();
    }, [refetch]);

    return { collection, fields, loading, error, refetch };
}
