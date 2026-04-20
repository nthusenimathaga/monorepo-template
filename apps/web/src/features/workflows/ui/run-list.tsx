import { useState } from 'react';
import { Button, Card } from '@heroui/react';
import { useNavigate } from '@tanstack/react-router';
import { apiClient } from '#/lib/api/core/client';
import type { RunStatus } from '#/lib/api/types/contracts';
import { ThemedAlert } from '#/features/auth/ui/themed-alert';
import { usePermissions } from '#/features/auth/model/use-permissions';
import { ACTIVE_STATUSES, useWorkflowRuns } from '../model/use-workflow-runs';

function runStatusTone(status: RunStatus) {
    switch (status) {
        case 'completed':
            return 'bg-success/10 text-success border-success/25';
        case 'running':
            return 'bg-primary/10 text-primary border-primary/25';
        case 'failed':
            return 'bg-danger/10 text-danger border-danger/25';
        case 'cancelled':
            return 'bg-muted/15 text-muted border-border';
        case 'pending':
        default:
            return 'bg-warning/10 text-warning border-warning/25';
    }
}

function formatDuration(startedAt?: string, completedAt?: string): string {
    if (!startedAt) return '—';
    const start = new Date(startedAt).getTime();
    const end = completedAt ? new Date(completedAt).getTime() : Date.now();
    const ms = end - start;
    if (ms < 1000) return `${ms}ms`;
    if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
    const mins = Math.floor(ms / 60_000);
    const secs = Math.floor((ms % 60_000) / 1000);
    return `${mins}m ${secs}s`;
}

function shortId(id: string) {
    return id.slice(0, 8);
}

export function RunList({ workflowId }: { workflowId: string }) {
    const navigate = useNavigate();
    const { runs, loading, loadingMore, error, hasMore, refetch, loadMore } = useWorkflowRuns(workflowId);
    const { has } = usePermissions();
    const canCancel = has('workflows:cancel');
    const [cancelError, setCancelError] = useState<string | null>(null);
    const [cancellingId, setCancellingId] = useState<string | null>(null);

    const handleCancel = async (runId: string) => {
        setCancelError(null);
        setCancellingId(runId);
        try {
            await apiClient.cancelRun(runId);
            await refetch();
        } catch {
            setCancelError('Unable to cancel this run. Please try again.');
        } finally {
            setCancellingId(null);
        }
    };

    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="font-display text-3xl font-extrabold text-black">Run history</h1>
                <div className="flex items-center gap-2">
                    <Button
                        variant="outline"
                        onPress={() => void navigate({ to: '/workflows/$workflowId', params: { workflowId } })}
                    >
                        Back to workflow
                    </Button>
                    <Button variant="outline" onPress={() => void refetch()}>
                        Refresh
                    </Button>
                </div>
            </div>

            {cancelError && (
                <ThemedAlert status="danger" title="Cancel failed" description={cancelError} />
            )}

            {loading && (
                <p className="text-sm uppercase tracking-[0.14em] text-muted">Loading runs...</p>
            )}

            {!loading && error && (
                <ThemedAlert status="danger" title="Unable to load runs" description={error} />
            )}

            {!loading && !error && runs.length === 0 && (
                <Card className="border border-border/80 bg-surface p-8 text-center">
                    <p className="text-sm text-muted">No runs yet. Trigger the workflow from the detail page.</p>
                </Card>
            )}

            {!loading && runs.length > 0 && (
                <Card className="border border-border/80 bg-surface">
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b border-border/60 text-left text-xs uppercase tracking-[0.12em] text-muted">
                                    <th className="px-4 py-3 font-semibold">Run ID</th>
                                    <th className="px-4 py-3 font-semibold">Status</th>
                                    <th className="px-4 py-3 font-semibold">Trigger</th>
                                    <th className="px-4 py-3 font-semibold">Started</th>
                                    <th className="px-4 py-3 font-semibold">Duration</th>
                                    <th className="px-4 py-3 font-semibold"></th>
                                </tr>
                            </thead>
                            <tbody>
                                {runs.map((run) => (
                                    <tr
                                        key={run.id}
                                        className="cursor-pointer border-b border-border/40 last:border-0 hover:bg-muted/5"
                                        onClick={() =>
                                            void navigate({
                                                to: '/workflows/$workflowId/runs/$runId',
                                                params: { workflowId, runId: run.id },
                                            })
                                        }
                                    >
                                        <td className="px-4 py-3 font-mono text-xs text-muted">
                                            {shortId(run.id)}
                                        </td>
                                        <td className="px-4 py-3">
                                            <span
                                                className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase tracking-[0.1em] ${runStatusTone(run.status)}`}
                                            >
                                                {run.status}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-muted">{run.triggerType}</td>
                                        <td className="px-4 py-3 text-muted">
                                            {run.startedAt
                                                ? new Date(run.startedAt).toLocaleString()
                                                : '—'}
                                        </td>
                                        <td className="px-4 py-3 tabular-nums text-muted">
                                            {formatDuration(run.startedAt, run.completedAt)}
                                        </td>
                                        <td
                                            className="px-4 py-3"
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            {canCancel && ACTIVE_STATUSES.has(run.status) ? (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    isLoading={cancellingId === run.id}
                                                    isDisabled={cancellingId !== null}
                                                    onPress={() => void handleCancel(run.id)}
                                                >
                                                    Cancel
                                                </Button>
                                            ) : null}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    {hasMore && (
                        <div className="flex justify-center p-4">
                            <Button
                                variant="outline"
                                onPress={() => void loadMore()}
                                isDisabled={loadingMore}
                            >
                                {loadingMore ? 'Loading...' : 'Load more'}
                            </Button>
                        </div>
                    )}
                </Card>
            )}
        </div>
    );
}
