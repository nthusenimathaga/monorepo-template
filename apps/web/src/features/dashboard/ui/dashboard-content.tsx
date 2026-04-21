import { useState } from 'react';
import { Card, Spinner } from '@heroui/react';
import { useDashboardStats } from '../model/use-dashboard-stats';
import type { RunStatsWindow } from '#/lib/api/types/contracts';
import { StatsCard } from './stats-card';
import { AlertBanner } from './alert-banner';

interface DashboardContentProps {
    window?: RunStatsWindow;
}

export function DashboardContent({ window = '24h' }: DashboardContentProps) {
    const { stats, isLoading, error, refresh } = useDashboardStats(window);
    const [dismissedAlert, setDismissedAlert] = useState(false);

    if (isLoading) {
        return (
            <div className="flex items-center justify-center py-16">
                <Spinner />
            </div>
        );
    }

    if (error && !stats) {
        return (
            <div className="flex flex-col gap-4">
                <AlertBanner message={error} onDismiss={refresh} />
            </div>
        );
    }

    // Compute alerts
    let hasDrift = false;
    let hasDLQBacklog = false;

    if (stats && !stats.schedulerDriftUnavailable && stats.schedulerDrift) {
        hasDrift =
            stats.schedulerDrift.totals.missing > 0 ||
            stats.schedulerDrift.totals.orphaned > 0 ||
            stats.schedulerDrift.totals.drifted > 0;
    }

    if (stats && stats.queueDepth && stats.queueDepth.dlq) {
        hasDLQBacklog = stats.queueDepth.dlq.approximate > 0;
    }

    return (
        <div className="flex flex-col gap-6">
            {/* Alerts */}
            {!dismissedAlert && (hasDrift || hasDLQBacklog) && (
                <AlertBanner
                    message={
                        hasDrift && hasDLQBacklog
                            ? '⚠️ Scheduler drift and DLQ backlog detected'
                            : hasDrift
                                ? '⚠️ Scheduler drift detected'
                                : '⚠️ DLQ backlog detected'
                    }
                    onDismiss={() => setDismissedAlert(true)}
                />
            )}

            {/* Workflow Metrics */}
            <Card className="p-6">
                <h2 className="mb-4 text-lg font-semibold">Workflows</h2>
                <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
                    <StatsCard label="Total" value={stats?.workflowCounts?.total ?? 0} />
                    <StatsCard label="Draft" value={stats?.workflowCounts?.draft ?? 0} />
                    <StatsCard label="Active" value={stats?.workflowCounts?.active ?? 0} isHighlight />
                    <StatsCard label="Archived" value={stats?.workflowCounts?.archived ?? 0} />
                </div>
            </Card>

            {/* Run Metrics */}
            <Card className="p-6">
                <h2 className="mb-4 text-lg font-semibold">Runs ({window})</h2>
                <div className="grid gap-4 sm:grid-cols-3 md:grid-cols-6">
                    <StatsCard label="Total" value={stats?.runs?.runs?.total ?? 0} />
                    <StatsCard label="Pending" value={stats?.runs?.runs?.pending ?? 0} isWarning />
                    <StatsCard label="Running" value={stats?.runs?.runs?.running ?? 0} />
                    <StatsCard label="Completed" value={stats?.runs?.runs?.completed ?? 0} isHighlight />
                    <StatsCard label="Failed" value={stats?.runs?.runs?.failed ?? 0} isDanger />
                    <StatsCard label="Cancelled" value={stats?.runs?.runs?.cancelled ?? 0} />
                </div>
            </Card>

            {/* Top Failing Workflows */}
            {stats?.runs?.topFailing && stats.runs.topFailing.length > 0 && (
                <Card className="p-6">
                    <h2 className="mb-4 text-lg font-semibold">Top Failing Workflows ({window})</h2>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b border-foreground-200">
                                    <th className="pb-2 text-left font-semibold">Workflow ID</th>
                                    <th className="pb-2 text-right font-semibold">Failed Runs</th>
                                </tr>
                            </thead>
                            <tbody>
                                {stats.runs.topFailing.map((wf) => (
                                    <tr key={wf.workflowId} className="border-b border-foreground-100">
                                        <td className="py-2 text-foreground-700">
                                            <code className="text-xs bg-foreground-50 px-2 py-1 rounded">
                                                {wf.workflowId.slice(0, 12)}…
                                            </code>
                                        </td>
                                        <td className="py-2 text-right text-danger font-semibold">
                                            {wf.failedCount}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </Card>
            )}

            {/* Queue Depth */}
            {stats?.queueDepth && (
                <Card className="p-6">
                    <h2 className="mb-4 text-lg font-semibold">Queue Depth</h2>
                    <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-6">
                        <StatsCard label="Primary Approx" value={stats.queueDepth.primary.approximate} />
                        <StatsCard label="Primary In-Flight" value={stats.queueDepth.primary.inFlight} />
                        <StatsCard label="Primary Delayed" value={stats.queueDepth.primary.delayed} />

                        {stats.queueDepth.dlq && (
                            <>
                                <StatsCard
                                    label="DLQ Approx"
                                    value={stats.queueDepth.dlq.approximate}
                                    isDanger={stats.queueDepth.dlq.approximate > 0}
                                />
                                <StatsCard label="DLQ In-Flight" value={stats.queueDepth.dlq.inFlight} />
                                <StatsCard label="DLQ Delayed" value={stats.queueDepth.dlq.delayed} />
                            </>
                        )}
                    </div>
                </Card>
            )}

            {/* Scheduler Drift */}
            {!stats?.schedulerDriftUnavailable && stats?.schedulerDrift && (
                <Card className="p-6">
                    <h2 className="mb-4 text-lg font-semibold">Scheduler Drift</h2>
                    <div className="grid gap-4 sm:grid-cols-4">
                        <StatsCard label="Expected" value={stats.schedulerDrift.totals.expected} />
                        <StatsCard label="Actual" value={stats.schedulerDrift.totals.actual} />
                        <StatsCard
                            label="Missing"
                            value={stats.schedulerDrift.totals.missing}
                            isDanger={stats.schedulerDrift.totals.missing > 0}
                        />
                        <StatsCard
                            label="Orphaned"
                            value={stats.schedulerDrift.totals.orphaned}
                            isWarning={stats.schedulerDrift.totals.orphaned > 0}
                        />
                    </div>
                </Card>
            )}

            {/* Rate Limit Hits */}
            {stats?.rateLimitHits && (
                <Card className="p-6">
                    <h2 className="mb-4 text-lg font-semibold">Rate Limiting (Last 24h)</h2>
                    <StatsCard
                        label="Rate-Limited Messages"
                        value={stats.rateLimitHits.count}
                        isWarning={stats.rateLimitHits.count > 0}
                    />
                </Card>
            )}
        </div>
    );
}
