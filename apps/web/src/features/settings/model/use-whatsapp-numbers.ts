import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '#/lib/api/core/client';
import type { WhatsappNumber } from '#/lib/api/types/contracts';

export interface UseWhatsappNumbersResult {
    numbers: WhatsappNumber[];
    loading: boolean;
    error: string | null;
    refetch: () => Promise<void>;
}

export function useWhatsappNumbers(): UseWhatsappNumbersResult {
    const [numbers, setNumbers] = useState<WhatsappNumber[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const refetch = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const result = await apiClient.listWhatsappNumbers();
            setNumbers(result.numbers);
        } catch {
            setError('Unable to load WhatsApp numbers right now.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void refetch();
    }, [refetch]);

    return { numbers, loading, error, refetch };
}
