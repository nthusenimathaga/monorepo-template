import { useMemo, useState } from 'react'
import { Button, Card, ListBox, Select } from '@heroui/react'
import type { ColumnDef } from '@tanstack/react-table'
import { useNavigate } from '@tanstack/react-router'
import { apiClient } from '#/lib/api/core/client'
import { TanstackTable } from '#/components/ui/tanstack-table'
import type { RunStatus, WorkflowRun } from '#/lib/api/types/contracts'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import { usePermissions } from '#/features/auth/model/use-permissions'
import { Breadcrumbs } from '#/components/breadcrumbs'
import { useWorkflow } from '../model/use-workflow'
import { ACTIVE_STATUSES, useWorkflowRuns } from '../model/use-workflow-runs'

const ALL_STATUSES: RunStatus[] = [
    'pending',
    'running',
    'completed',
    'failed',
    'cancelled',
]

type RunFilters = {
    statuses: Set<RunStatus>
    triggerType: string
    dateFrom: string
    dateTo: string
}

function applyFilters(runs: WorkflowRun[], filters: RunFilters): WorkflowRun[] {
    return runs.filter((run) => {
        if (filters.statuses.size > 0 && !filters.statuses.has(run.status))
            return false
        if (filters.triggerType && run.triggerType !== filters.triggerType)
            return false
        if (filters.dateFrom) {
            const from = new Date(filters.dateFrom).getTime()
            const started = run.startedAt ? new Date(run.startedAt).getTime() : 0
            if (started < from) return false
        }
        if (filters.dateTo) {
            const to = new Date(filters.dateTo).getTime() + 86_400_000 // inclusive day
            const started = run.startedAt ? new Date(run.startedAt).getTime() : 0
            if (started >= to) return false
        }
        return true
    })
}

function RunFiltersBar({
    runs,
    filters,
    onChange,
}: {
    runs: WorkflowRun[]
    filters: RunFilters
    onChange: (f: RunFilters) => void
}) {
    const triggerTypes = useMemo(
        () => [...new Set(runs.map((r) => r.triggerType).filter(Boolean))].sort(),
        [runs],
    )

    const toggleStatus = (s: RunStatus) => {
        const next = new Set(filters.statuses)
        if (next.has(s)) next.delete(s)
        else next.add(s)
        onChange({ ...filters, statuses: next })
    }

    return (
        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border/60 bg-surface p-3">
            {/* Status chips */}
            <div className="flex flex-wrap gap-1.5">
                {ALL_STATUSES.map((s) => (
                    <button
                        key={s}
                        type="button"
                        onClick={() => toggleStatus(s)}
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase tracking-[0.1em] transition-colors ${filters.statuses.has(s)
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border bg-background text-muted hover:border-primary/40'
                            }`}
                    >
                        {s}
                    </button>
                ))}
            </div>

            {/* Trigger type */}
            {triggerTypes.length > 0 && (
                <Select
                    aria-label="Filter runs by trigger"
                    variant="secondary"
                    value={filters.triggerType || null}
                    onChange={(value) =>
                        onChange({ ...filters, triggerType: value ? String(value) : '' })
                    }
                    className="w-[170px]"
                >
                    <Select.Trigger className="h-[30px] rounded-md border border-border bg-background px-2.5 py-1 text-xs text-black">
                        <Select.Value />
                        <Select.Indicator />
                    </Select.Trigger>
                    <Select.Popover>
                        <ListBox>
                            <ListBox.Item id="" textValue="All triggers">
                                All triggers
                            </ListBox.Item>
                            {triggerTypes.map((t) => (
                                <ListBox.Item key={t} id={t} textValue={t}>
                                    {t}
                                </ListBox.Item>
                            ))}
                        </ListBox>
                    </Select.Popover>
                </Select>
            )}

            {/* Date range */}
            <div className="flex items-center gap-1.5">
                <input
                    type="date"
                    value={filters.dateFrom}
                    onChange={(e) => onChange({ ...filters, dateFrom: e.target.value })}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs text-black"
                    aria-label="From date"
                />
                <span className="text-xs text-muted">–</span>
                <input
                    type="date"
                    value={filters.dateTo}
                    onChange={(e) => onChange({ ...filters, dateTo: e.target.value })}
                    className="rounded-md border border-border bg-background px-2 py-1 text-xs text-black"
                    aria-label="To date"
                />
            </div>

            {/* Clear */}
            {(filters.statuses.size > 0 ||
                filters.triggerType ||
                filters.dateFrom ||
                filters.dateTo) && (
                    <button
                        type="button"
                        onClick={() =>
                            onChange({
                                statuses: new Set(),
                                triggerType: '',
                                dateFrom: '',
                                dateTo: '',
                            })
                        }
                        className="text-xs text-muted underline hover:text-black"
                    >
                        Clear filters
                    </button>
                )}
        </div>
    )
}

function runStatusTone(status: RunStatus) {
    switch (status) {
        case 'completed':
            return 'bg-success/10 text-success border-success/25'
        case 'running':
            return 'bg-primary/10 text-primary border-primary/25'
        case 'failed':
            return 'bg-danger/10 text-danger border-danger/25'
        case 'cancelled':
            return 'bg-muted/15 text-muted border-border'
        case 'pending':
        default:
            return 'bg-warning/10 text-warning border-warning/25'
    }
}

function formatDuration(startedAt?: string, completedAt?: string): string {
    if (!startedAt) return '—'
    const start = new Date(startedAt).getTime()
    const end = completedAt ? new Date(completedAt).getTime() : Date.now()
    const ms = end - start
    if (ms < 1000) return `${ms}ms`
    if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
    const mins = Math.floor(ms / 60_000)
    const secs = Math.floor((ms % 60_000) / 1000)
    return `${mins}m ${secs}s`
}

function shortId(id: string) {
    return id.slice(0, 8)
}

export function RunList({ workflowId }: { workflowId: string }) {
    const navigate = useNavigate()
    const { runs, loading, loadingMore, error, hasMore, refetch, loadMore } =
        useWorkflowRuns(workflowId)
    const { workflow } = useWorkflow(workflowId)
    const { has } = usePermissions()
    const canCancel = has('workflows:cancel')
    const [cancelError, setCancelError] = useState<string | null>(null)
    const [cancellingId, setCancellingId] = useState<string | null>(null)
    const [filters, setFilters] = useState<RunFilters>({
        statuses: new Set(),
        triggerType: '',
        dateFrom: '',
        dateTo: '',
    })

    const filteredRuns = useMemo(
        () => applyFilters(runs, filters),
        [runs, filters],
    )

    const runColumns = useMemo<ColumnDef<WorkflowRun>[]>(
        () => [
            {
                id: 'id',
                header: 'Run ID',
                accessorFn: (row) => row.id,
                cell: ({ row }) => (
                    <span className="font-mono text-xs text-muted">{shortId(row.original.id)}</span>
                ),
            },
            {
                id: 'status',
                header: 'Status',
                accessorFn: (row) => row.status,
                cell: ({ row }) => (
                    <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase tracking-[0.1em] ${runStatusTone(row.original.status)}`}
                    >
                        {row.original.status}
                    </span>
                ),
            },
            {
                id: 'triggerType',
                header: 'Trigger',
                accessorFn: (row) => row.triggerType,
                cell: ({ row }) => row.original.triggerType,
            },
            {
                id: 'startedAt',
                header: 'Started',
                accessorFn: (row) => row.startedAt ?? '',
                cell: ({ row }) =>
                    row.original.startedAt
                        ? new Date(row.original.startedAt).toLocaleString()
                        : '—',
            },
            {
                id: 'duration',
                header: 'Duration',
                accessorFn: (row) => {
                    const started = row.startedAt ? new Date(row.startedAt).getTime() : 0
                    const completed = row.completedAt ? new Date(row.completedAt).getTime() : Date.now()
                    return completed - started
                },
                cell: ({ row }) => formatDuration(row.original.startedAt, row.original.completedAt),
            },
            {
                id: 'actions',
                header: '',
                enableSorting: false,
                cell: ({ row }) =>
                    canCancel && ACTIVE_STATUSES.has(row.original.status) ? (
                        <div onClick={(e) => e.stopPropagation()}>
                            <Button
                                variant="outline"
                                size="sm"
                                isLoading={cancellingId === row.original.id}
                                isDisabled={cancellingId !== null}
                                onPress={() => void handleCancel(row.original.id)}
                            >
                                Cancel
                            </Button>
                        </div>
                    ) : null,
            },
        ],
        [canCancel, cancellingId],
    )

    const handleCancel = async (runId: string) => {
        setCancelError(null)
        setCancellingId(runId)
        try {
            await apiClient.cancelRun(runId)
            await refetch()
        } catch {
            setCancelError('Unable to cancel this run. Please try again.')
        } finally {
            setCancellingId(null)
        }
    }

    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            <Breadcrumbs
                items={[
                    { label: 'Activity', to: '/activity' },
                    {
                        label: workflow?.name ?? 'Automation',
                        to: '/automations/$automationId',
                        params: { automationId: workflowId },
                    },
                ]}
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="font-display text-3xl font-extrabold text-black">
                    Activity
                </h1>
                <div className="flex items-center gap-2">
                    <Button
                        variant="outline"
                        onPress={() =>
                            void navigate({
                                to: '/automations/$automationId',
                                params: { automationId: workflowId },
                            })
                        }
                    >
                        Back to automation
                    </Button>
                    <Button variant="outline" onPress={() => void refetch()}>
                        Refresh
                    </Button>
                </div>
            </div>

            {cancelError && (
                <ThemedAlert
                    status="danger"
                    title="Cancel failed"
                    description={cancelError}
                />
            )}

            {!loading && runs.length > 0 && (
                <RunFiltersBar runs={runs} filters={filters} onChange={setFilters} />
            )}

            {loading && (
                <p className="text-sm uppercase tracking-[0.14em] text-muted">
                    Loading runs...
                </p>
            )}

            {!loading && error && (
                <ThemedAlert
                    status="danger"
                    title="Unable to load runs"
                    description={error}
                />
            )}

            {!loading && !error && runs.length === 0 && (
                <Card className="border border-border/80 bg-surface p-8 text-center">
                    <p className="text-sm text-muted">
                        No runs yet. Run the automation from its detail page.
                    </p>
                </Card>
            )}

            {!loading && runs.length > 0 && filteredRuns.length === 0 && (
                <Card className="border border-border/80 bg-surface p-8 text-center">
                    <p className="text-sm text-muted">
                        No runs match the current filters.
                    </p>
                </Card>
            )}

            {!loading && filteredRuns.length > 0 && (
                <Card className="border border-border/80 bg-surface">
                    <TanstackTable
                        ariaLabel="Workflow runs"
                        columns={runColumns}
                        data={filteredRuns}
                        minWidthClassName="min-w-[980px]"
                        pageSize={12}
                        rowClassName={() => 'cursor-pointer hover:bg-muted/5'}
                        rowOnClick={(row) =>
                            void navigate({
                                to: '/activity/$runId',
                                params: { runId: row.original.id },
                                search: { automationId: workflowId },
                            })
                        }
                    />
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
    )
}
