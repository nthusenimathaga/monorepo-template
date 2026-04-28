import { useMemo, useState } from 'react'
import { Button, Card } from '@heroui/react'
import { useNavigate } from '@tanstack/react-router'
import { apiClient } from '#/lib/api/core/client'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import { usePermissions } from '#/features/auth/model/use-permissions'
import { useWorkflowRun } from '#/features/workflows/model/use-workflow-run'
import type { ActivityItem } from '../model/use-activity'

function runStatusTone(status: ActivityItem['run']['status']) {
    switch (status) {
        case 'completed':
            return 'border-success/25 bg-success/10 text-success'
        case 'running':
            return 'border-primary/25 bg-primary/10 text-primary'
        case 'failed':
            return 'border-danger/25 bg-danger/10 text-danger'
        case 'cancelled':
            return 'border-border bg-muted/15 text-muted'
        case 'pending':
        default:
            return 'border-warning/25 bg-warning/10 text-warning'
    }
}

function formatDuration(startedAt?: string, completedAt?: string): string {
    if (!startedAt) return '—'
    const start = new Date(startedAt).getTime()
    const end = completedAt ? new Date(completedAt).getTime() : Date.now()
    const durationMs = Math.max(end - start, 0)
    if (durationMs < 1000) return `${durationMs}ms`
    if (durationMs < 60_000) return `${(durationMs / 1000).toFixed(1)}s`

    const minutes = Math.floor(durationMs / 60_000)
    const seconds = Math.floor((durationMs % 60_000) / 1000)
    return `${minutes}m ${seconds}s`
}

function previewOutput(value: unknown): string | null {
    if (value == null) return null
    if (typeof value === 'string') return value.slice(0, 120)

    const serialized = JSON.stringify(value)
    return serialized.length > 120 ? `${serialized.slice(0, 117)}...` : serialized
}

function ExpandedRunContent({
    item,
    onViewTrace,
    onRefresh,
}: {
    item: ActivityItem
    onViewTrace: () => void
    onRefresh: () => Promise<void>
}) {
    const navigate = useNavigate()
    const { has } = usePermissions()
    const { run, steps, loading } = useWorkflowRun(item.run.id)
    const [retrying, setRetrying] = useState(false)
    const [retryError, setRetryError] = useState<string | null>(null)
    const [retryNotice, setRetryNotice] = useState<string | null>(null)
    const canRetry = has('workflows:trigger')
    const outputText = useMemo(() => previewOutput(run?.output ?? item.run.output), [run?.output, item.run.output])

    const retryRun = async () => {
        setRetryError(null)
        setRetryNotice(null)
        setRetrying(true)

        try {
            const result = await apiClient.triggerWorkflow(item.workflowId, {})
            setRetryNotice(`Started new run ${result.runId.slice(0, 8)}.`)
            await onRefresh()
        } catch {
            setRetryError('Unable to retry this automation right now.')
        } finally {
            setRetrying(false)
        }
    }

    return (
        <div className="border-t border-border/50 px-4 pb-4 pt-3">
            {retryError ? (
                <div className="mb-3">
                    <ThemedAlert status="danger" title="Retry failed" description={retryError} />
                </div>
            ) : null}
            {retryNotice ? (
                <div className="mb-3">
                    <ThemedAlert status="success" title="Retry started" description={retryNotice} />
                </div>
            ) : null}

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
                <div className="space-y-3">
                    <div className="grid gap-3 text-sm sm:grid-cols-3">
                        <div>
                            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                                Steps
                            </p>
                            <p className="mt-1 text-foreground">
                                {loading ? 'Loading…' : steps.length}
                            </p>
                        </div>
                        <div>
                            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                                Duration
                            </p>
                            <p className="mt-1 text-foreground">
                                {formatDuration(item.run.startedAt, item.run.completedAt)}
                            </p>
                        </div>
                        <div>
                            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                                Trigger
                            </p>
                            <p className="mt-1 text-foreground">{item.run.triggerType}</p>
                        </div>
                    </div>

                    <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                            Output preview
                        </p>
                        <p className="mt-1 text-sm text-muted">
                            {outputText ?? 'No output captured for this run yet.'}
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap gap-2 lg:justify-end">
                    <Button variant="outline" size="sm" onPress={onViewTrace}>
                        View trace
                    </Button>
                    {canRetry ? (
                        <Button
                            variant="outline"
                            size="sm"
                            onPress={() => void retryRun()}
                            isPending={retrying}
                            isDisabled={item.run.status === 'running' || item.run.status === 'pending'}
                        >
                            Retry
                        </Button>
                    ) : null}
                    <Button
                        variant="outline"
                        size="sm"
                        onPress={() =>
                            void navigate({
                                to: '/automations/$automationId',
                                params: { automationId: item.workflowId },
                            })
                        }
                    >
                        Debug
                    </Button>
                </div>
            </div>
        </div>
    )
}

export function ActivityRunCard({
    item,
    onViewTrace,
    onRefresh,
    compact = false,
}: {
    item: ActivityItem
    onViewTrace: (item: ActivityItem) => void
    onRefresh: () => Promise<void>
    compact?: boolean
}) {
    const [open, setOpen] = useState(compact)

    return (
        <Card className="border border-border/80 bg-surface">
            <button
                type="button"
                onClick={() => setOpen((current) => !current)}
                className="flex w-full flex-col gap-3 px-4 py-4 text-left sm:flex-row sm:items-center sm:justify-between"
                aria-expanded={open}
            >
                <div className="flex min-w-0 items-start gap-3">
                    <span
                        className={`mt-0.5 inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] ${runStatusTone(item.run.status)}`}
                    >
                        {item.run.status}
                    </span>
                    <div className="min-w-0">
                        <p className="truncate font-semibold text-foreground">
                            {item.workflowName}
                        </p>
                        <p className="mt-1 text-sm text-muted">
                            {new Date(item.run.startedAt ?? item.run.createdAt).toLocaleTimeString([], {
                                hour: 'numeric',
                                minute: '2-digit',
                            })}
                            {' · '}
                            {item.run.triggerType}
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-3 text-sm text-muted">
                    <span>{formatDuration(item.run.startedAt, item.run.completedAt)}</span>
                    <span>{open ? 'Hide' : 'Details'}</span>
                </div>
            </button>

            {open ? (
                <ExpandedRunContent
                    item={item}
                    onViewTrace={() => onViewTrace(item)}
                    onRefresh={onRefresh}
                />
            ) : null}
        </Card>
    )
}