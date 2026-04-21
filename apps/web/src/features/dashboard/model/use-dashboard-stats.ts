import { useState, useEffect, useCallback } from 'react';
import { apiClient } from '#/lib/api/client';
import type {
    OpsQueueDepthResponse,
    OpsSchedulerDriftResponse,
    OpsRunStats,
    OpsWorkflowCounts,
    OpsRateLimitHits,
    RunStatsWindow,
} from '#/lib/api/types/contracts';

export interface DashboardStats {
    queueDepth: OpsQueueDepthResponse | null;
    schedulerDrift: OpsSchedulerDriftResponse | null;
    /** null means 501 — adapter doesn't support listSchedules (dev mode) */
    schedulerDriftUnavailable: boolean;
    runs: OpsRunStats | null;
    workflowCounts: OpsWorkflowCounts | null;
    rateLimitHits: OpsRateLimitHits | null;
}

export interface UseDashboardStatsReturn {
    stats: DashboardStats | null;
    isLoading: boolean;
    error: string | null;
    refresh: () => void;
}

const INITIAL: DashboardStats = {
    queueDepth: null,
    schedulerDrift: null,
    schedulerDriftUnavailable: false,
    runs: null,
    workflowCounts: null,
    rateLimitHits: null,
};

export function useDashboardStats(window: RunStatsWindow = '24h'): UseDashboardStatsReturn {
    const [stats, setStats] = useState<DashboardStats | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [tick, setTick] = useState(0);

    const refresh = useCallback(() => setTick((t) => t + 1), []);

    useEffect(() => {
        let cancelled = false;

        async function load() {
            setIsLoading(true);
            setError(null);

            const result: DashboardStats = { ...INITIAL };

            const [queueResult, driftResult, runStatsResult] = await Promise.allSettled([
                apiClient.getOpsQueueDepth(),
                apiClient.getOpsSchedulerDrift(),
                apiClient.getOpsRunStats(window),
            ]);

            if (queueResult.status === 'fulfilled') {
                result.queueDepth = queueResult.value;
            }

            if (driftResult.status === 'fulfilled') {
                result.schedulerDrift = driftResult.value;
            } else {
                // 501 = adapter doesn't support listSchedules — not an error
                const err = driftResult.reason as { statusCode?: number };
                if (err?.statusCode === 501) {
                    result.schedulerDriftUnavailable = true;
                }
            }

            if (runStatsResult.status === 'fulfilled') {
                result.runs = runStatsResult.value.runStats;
                result.workflowCounts = runStatsResult.value.workflowCounts;
                result.rateLimitHits = runStatsResult.value.rateLimitHits;
            }

            const allFailed =
                queueResult.status === 'rejected' &&
                driftResult.status === 'rejected' &&
                !result.schedulerDriftUnavailable &&
                runStatsResult.status === 'rejected';

            if (!cancelled) {
                setStats(result);
                if (allFailed) {
                    setError('Failed to load dashboard stats');
                }
                setIsLoading(false);
            }
        }

        load();
        return () => {
            cancelled = true;
        };
    }, [window, tick]);

    return { stats, isLoading, error, refresh };
}
