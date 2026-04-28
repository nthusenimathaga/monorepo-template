import { useMemo } from 'react'
import { Button, Card, ListBox, Select } from '@heroui/react'
import { Skeleton } from '#/components/skeleton'
import type { ActivityFilters } from '../lib/activity-filters'
import type { ActivityItem } from '../model/use-activity'
import { ActivityRunCard } from './activity-run-card'

function groupLabel(date: Date): string {
    const today = new Date()
    const todayKey = today.toDateString()
    const yesterday = new Date(today)
    yesterday.setDate(today.getDate() - 1)
    const dateKey = date.toDateString()

    if (dateKey === todayKey) return 'Today'
    if (dateKey === yesterday.toDateString()) return 'Yesterday'

    return date.toLocaleDateString(undefined, {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
    })
}

export function ActivityTimeline({
    items,
    filters,
    loading,
    error,
    workflowOptions,
    workflowName,
    onChangeFilters,
    onClearWorkflowFilter,
    onViewTrace,
    onRefresh,
    title = 'Activity',
    description,
    compact = false,
}: {
    items: ActivityItem[]
    filters: ActivityFilters
    loading: boolean
    error: string | null
    workflowOptions: Array<{ value: string; label: string }>
    workflowName: string | null
    onChangeFilters: (filters: ActivityFilters) => void
    onClearWorkflowFilter?: () => void
    onViewTrace: (item: ActivityItem) => void
    onRefresh: () => Promise<void>
    title?: string
    description?: string
    compact?: boolean
}) {
    const groupedItems = useMemo(() => {
        const groups = new Map<string, ActivityItem[]>()

        for (const item of items) {
            const label = groupLabel(new Date(item.run.startedAt ?? item.run.createdAt))
            const current = groups.get(label) ?? []
            current.push(item)
            groups.set(label, current)
        }

        return Array.from(groups.entries())
    }, [items])

    return (
        <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 className="font-display text-2xl font-extrabold text-foreground">
                        {title}
                    </h2>
                    <p className="mt-1 text-sm text-muted">
                        {description ??
                            'Browse recent runs, inspect failures, and reopen traces without leaving the page.'}
                    </p>
                </div>
                {!compact ? (
                    <Button variant="outline" onPress={() => void onRefresh()}>
                        Refresh
                    </Button>
                ) : null}
            </div>

            <Card className="border border-border/80 bg-surface p-4">
                <div className="grid gap-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
                    <label className="flex flex-col gap-1.5 text-sm text-foreground">
                        <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                            Automation
                        </span>
                        <Select
                            aria-label="Filter activity by automation"
                            variant="secondary"
                            value={filters.automationId ?? ''}
                            onChange={(value) =>
                                onChangeFilters({
                                    ...filters,
                                    automationId: value ? String(value) : undefined,
                                })
                            }
                            isDisabled={compact || workflowOptions.length <= 1}
                        >
                            <Select.Trigger className="rounded-xl border border-border/80 bg-background px-3 py-2 text-sm text-foreground">
                                <Select.Value />
                                <Select.Indicator />
                            </Select.Trigger>
                            <Select.Popover>
                                <ListBox>
                                    <ListBox.Item id="" textValue="All automations">
                                        All automations
                                    </ListBox.Item>
                                    {workflowOptions.map((workflow) => (
                                        <ListBox.Item
                                            key={workflow.value}
                                            id={workflow.value}
                                            textValue={workflow.label}
                                        >
                                            {workflow.label}
                                        </ListBox.Item>
                                    ))}
                                </ListBox>
                            </Select.Popover>
                        </Select>
                    </label>

                    <label className="flex flex-col gap-1.5 text-sm text-foreground">
                        <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                            Status
                        </span>
                        <Select
                            aria-label="Filter activity by status"
                            variant="secondary"
                            value={filters.status ?? ''}
                            onChange={(value) =>
                                onChangeFilters({
                                    ...filters,
                                    status: value
                                        ? (String(value) as ActivityFilters['status'])
                                        : undefined,
                                })
                            }
                        >
                            <Select.Trigger className="rounded-xl border border-border/80 bg-background px-3 py-2 text-sm text-foreground">
                                <Select.Value />
                                <Select.Indicator />
                            </Select.Trigger>
                            <Select.Popover>
                                <ListBox>
                                    <ListBox.Item id="" textValue="All statuses">
                                        All statuses
                                    </ListBox.Item>
                                    <ListBox.Item id="completed" textValue="Completed">
                                        Completed
                                    </ListBox.Item>
                                    <ListBox.Item id="failed" textValue="Failed">
                                        Failed
                                    </ListBox.Item>
                                    <ListBox.Item id="running" textValue="Running">
                                        Running
                                    </ListBox.Item>
                                    <ListBox.Item id="pending" textValue="Pending">
                                        Pending
                                    </ListBox.Item>
                                    <ListBox.Item id="cancelled" textValue="Cancelled">
                                        Cancelled
                                    </ListBox.Item>
                                </ListBox>
                            </Select.Popover>
                        </Select>
                    </label>

                    <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-2">
                        <label className="flex flex-col gap-1.5 text-sm text-foreground">
                            <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                                From
                            </span>
                            <input
                                type="date"
                                value={filters.from ?? ''}
                                onChange={(event) =>
                                    onChangeFilters({
                                        ...filters,
                                        from: event.target.value || undefined,
                                    })
                                }
                                className="rounded-xl border border-border/80 bg-background px-3 py-2 text-sm text-foreground outline-none"
                            />
                        </label>
                        <label className="flex flex-col gap-1.5 text-sm text-foreground">
                            <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                                To
                            </span>
                            <input
                                type="date"
                                value={filters.to ?? ''}
                                onChange={(event) =>
                                    onChangeFilters({
                                        ...filters,
                                        to: event.target.value || undefined,
                                    })
                                }
                                className="rounded-xl border border-border/80 bg-background px-3 py-2 text-sm text-foreground outline-none"
                            />
                        </label>
                    </div>

                    {filters.automationId && onClearWorkflowFilter ? (
                        <div className="flex items-end">
                            <Button variant="ghost" onPress={onClearWorkflowFilter}>
                                Clear workflow filter
                            </Button>
                        </div>
                    ) : null}
                </div>

                {filters.automationId && workflowName ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                            Filter active
                        </span>
                        <span className="inline-flex rounded-full border border-primary/25 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
                            {workflowName}
                        </span>
                    </div>
                ) : null}
            </Card>

            {loading ? (
                <div className="flex flex-col gap-3">
                    {Array.from({ length: 5 }).map((_, i) => (
                        <Skeleton key={i} className="h-16" />
                    ))}
                </div>
            ) : null}

            {!loading && error ? (
                <Card className="border border-danger/20 bg-danger/5 p-4 text-sm text-danger">
                    {error}
                </Card>
            ) : null}

            {!loading && !error && items.length === 0 ? (
                <Card className="border border-border/80 bg-surface p-8 text-center">
                    <p className="text-sm text-muted">
                        No runs match the current filters.
                    </p>
                </Card>
            ) : null}

            {!loading && !error
                ? groupedItems.map(([label, group]) => (
                    <div key={label} className="flex flex-col gap-3">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                            {label}
                        </p>
                        <div className="flex flex-col gap-3">
                            {group.map((item) => (
                                <ActivityRunCard
                                    key={item.run.id}
                                    item={item}
                                    onViewTrace={onViewTrace}
                                    onRefresh={onRefresh}
                                    compact={compact}
                                />
                            ))}
                        </div>
                    </div>
                ))
                : null}
        </div>
    )
}