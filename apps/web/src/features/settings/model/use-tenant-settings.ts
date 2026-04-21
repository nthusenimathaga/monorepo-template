import { useEffect, useState } from 'react';
import { apiClient } from '#/lib/api/core/client';
import type {
    MessagingRateLimitsResponse,
    TenantIntegrationsResponse,
} from '#/lib/api/types/contracts';

export interface UseTenantSettingsResult {
    rateLimits: MessagingRateLimitsResponse | null;
    integrations: TenantIntegrationsResponse | null;
    loading: boolean;
    error: string | null;
}

export function useTenantSettings(): UseTenantSettingsResult {
    const [rateLimits, setRateLimits] = useState<MessagingRateLimitsResponse | null>(null);
    const [integrations, setIntegrations] = useState<TenantIntegrationsResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;

        async function load() {
            setLoading(true);
            setError(null);
            try {
                const [rl, ints] = await Promise.all([
                    apiClient.getMessagingRateLimits(),
                    apiClient.getTenantIntegrations(),
                ]);
                if (cancelled) return;
                setRateLimits(rl);
                setIntegrations(ints);
            } catch {
                if (!cancelled) setError('Unable to load tenant settings.');
            } finally {
                if (!cancelled) setLoading(false);
            }
        }

        void load();
        return () => {
            cancelled = true;
        };
    }, []);

    return { rateLimits, integrations, loading, error };
}
