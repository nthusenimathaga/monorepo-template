import { useState } from 'react'
import { Button, Card, Table, Tabs } from '@heroui/react'
import { Link, useNavigate } from '@tanstack/react-router'
import { Plus, RefreshCw, TrendingUp, AlertTriangle } from 'lucide-react'
import { useAuth } from '#/features/auth/model/use-auth'
import { useDashboardStats } from '../model/use-dashboard-stats'
import type { RunStatsWindow } from '#/lib/api/types/contracts'
import { Skeleton } from '#/components/skeleton'
import { StatsCard } from './stats-card'
import { AlertBanner } from './alert-banner'

function getGreeting(): string {
    const hour = new Date().getHours()
    if (hour < 12) return 'Good morning'
    if (hour < 17) return 'Good afternoon'
    return 'Good evening'
}

const WINDOW_OPTIONS: Array<{ value: RunStatsWindow; label: string; summary: string }> = [
    { value: '24h', label: 'Today', summary: 'today' },
    { value: '7d', label: 'Last 7 days', summary: 'this week' },
    { value: '30d', label: 'Last 30 days', summary: 'this month' },
]

export function DashboardContent() {
    const { user } = useAuth()
    const navigate = useNavigate()
    const [window, setWindow] = useState<RunStatsWindow>('24h')
    const { stats, isLoading, error, refresh } = useDashboardStats(window)
    const [dismissedAlert, setDismissedAlert] = useState(false)

    const displayName = user?.name ?? user?.email?.split('@')[0] ?? 'there'
    const windowSummary =
        WINDOW_OPTIONS.find((option) => option.value === window)?.summary ?? 'today'

    const runs = stats?.runs?.runs
    const totalRan = runs?.total ?? 0
    const succeeded = runs?.completed ?? 0
    const failed = runs?.failed ?? 0
    const pending = (runs?.pending ?? 0) + (runs?.running ?? 0)

    let hasDrift = false
    let hasDLQBacklog = false

    if (stats && !stats.schedulerDriftUnavailable && stats.schedulerDrift) {
        hasDrift =
            stats.schedulerDrift.totals.missing > 0 ||
            stats.schedulerDrift.totals.orphaned > 0 ||
            stats.schedulerDrift.totals.drifted > 0
    }

    if (stats?.queueDepth?.dlq) {
        hasDLQBacklog = stats.queueDepth.dlq.approximate > 0
    }

    return (
        <div className="flex w-full flex-col gap-6">
            {/* ── Greeting + quick action ── */}
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                    <h1 className="font-display text-3xl font-extrabold text-black">
                        {getGreeting()}, {displayName}
                    </h1>
                    <p className="mt-1 text-sm text-muted">
                        Here's what's happening with your automations.
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <Button
                        variant="outline"
                        onPress={() => void refresh()}
                        isDisabled={isLoading}
                    >
                        <RefreshCw size={16} />
                        Refresh
                    </Button>
                    <Button
                        variant="primary"
                        onPress={() => void navigate({ to: '/automations' })}
                    >
                        <Plus size={16} />
                        New automation
                    </Button>
                </div>
            </div>

            {/* ── Operational alerts ── */}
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

            {error && !stats && (
                <AlertBanner message={error} onDismiss={() => void refresh()} />
            )}

            {/* ── Window selector ── */}
            <Tabs
                className="w-full"
                selectedKey={window}
                onSelectionChange={(key) => setWindow(key as RunStatsWindow)}
            >
                <Tabs.ListContainer>
                    <Tabs.List aria-label="Run stats window" className="w-fit flex-nowrap">
                        {WINDOW_OPTIONS.map((option) => (
                            <Tabs.Tab id={option.value} key={option.value} className="whitespace-nowrap">
                                {option.label}
                                <Tabs.Indicator />
                            </Tabs.Tab>
                        ))}
                    </Tabs.List>
                </Tabs.ListContainer>
            </Tabs>

            {/* ── Summary + failed runs ── */}
            {isLoading ? (
                <div className="grid gap-4 lg:grid-cols-2">
                    <Skeleton className="h-40" />
                    <Skeleton className="h-40" />
                </div>
            ) : (
                <div className="grid gap-4 lg:grid-cols-2">
                    {/* What happened summary */}
                    <Card className="border border-border/80 bg-surface p-6">
                        <div className="flex items-start gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                                <TrendingUp size={18} className="text-primary" />
                            </div>
                            <div className="flex flex-col gap-1">
                                <h2 className="font-semibold text-foreground">
                                    What happened {windowSummary}
                                </h2>
                                {totalRan === 0 ? (
                                    <p className="text-sm text-muted">
                                        No automations ran during this period.
                                    </p>
                                ) : (
                                    <ul className="mt-1 flex flex-col gap-1 text-sm text-muted">
                                        <li>
                                            <span className="font-semibold text-foreground">
                                                {totalRan}
                                            </span>{' '}
                                            {totalRan === 1 ? 'automation' : 'automations'} ran
                                        </li>
                                        <li>
                                            <span className="font-semibold text-success">
                                                {succeeded}
                                            </span>{' '}
                                            succeeded
                                        </li>
                                        {failed > 0 && (
                                            <li>
                                                <span className="font-semibold text-danger">
                                                    {failed}
                                                </span>{' '}
                                                failed
                                            </li>
                                        )}
                                        {pending > 0 && (
                                            <li>
                                                <span className="font-semibold text-warning">
                                                    {pending}
                                                </span>{' '}
                                                still running
                                            </li>
                                        )}
                                    </ul>
                                )}
                            </div>
                        </div>
                    </Card>

                    {/* Failed runs alert or all-clear */}
                    {failed > 0 ? (
                        <Card className="border border-danger/30 bg-danger/5 p-6">
                            <div className="flex items-start gap-3">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-danger/10">
                                    <AlertTriangle size={18} className="text-danger" />
                                </div>
                                <div className="flex flex-col gap-2">
                                    <h2 className="font-semibold text-foreground">
                                        Failed runs ({failed})
                                    </h2>
                                    <p className="text-sm text-muted">
                                        Review recent failures before they affect your
                                        operations.
                                    </p>
                                    <Link
                                        to="/activity"
                                        search={{ status: 'failed' } as never}
                                        className="mt-1 text-sm font-medium text-danger hover:underline"
                                    >
                                        View failed runs →
                                    </Link>
                                </div>
                            </div>
                        </Card>
                    ) : (
                        <Card className="border border-success/30 bg-success/5 p-6">
                            <div className="flex items-start gap-3">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-success/10">
                                    <span className="text-base text-success">✓</span>
                                </div>
                                <div>
                                    <h2 className="font-semibold text-foreground">
                                        All clear
                                    </h2>
                                    <p className="mt-1 text-sm text-muted">
                                        No failed runs {windowSummary}. Everything is running
                                        smoothly.
                                    </p>
                                </div>
                            </div>
                        </Card>
                    )}
                </div>
            )}

            {/* ── Automation counts ── */}
            {isLoading ? (
                <Skeleton className="h-32" />
            ) : (
                <div>
                    <h2 className="mb-4 text-base font-semibold text-foreground">
                        Automations
                    </h2>
                    <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4">
                        <StatsCard
                            label="Total"
                            value={stats?.workflowCounts?.total ?? 0}
                        />
                        <StatsCard
                            label="Draft"
                            value={stats?.workflowCounts?.draft ?? 0}
                        />
                        <StatsCard
                            label="Active"
                            value={stats?.workflowCounts?.active ?? 0}
                            isHighlight
                        />
                        <StatsCard
                            label="Paused"
                            value={stats?.workflowCounts?.archived ?? 0}
                        />
                    </div>
                </div>
            )}

            {/* ── Runs by status ── */}
            {isLoading ? (
                <Skeleton className="h-32" />
            ) : (
                <div>
                    <h2 className="mb-4 text-base font-semibold text-foreground">
                        Runs by status ({window})
                    </h2>
                    <div className="grid gap-4 sm:grid-cols-3 md:grid-cols-6">
                        <StatsCard label="Total" value={runs?.total ?? 0} />
                        <StatsCard
                            label="Pending"
                            value={runs?.pending ?? 0}
                            isWarning
                        />
                        <StatsCard label="Running" value={runs?.running ?? 0} />
                        <StatsCard
                            label="Completed"
                            value={runs?.completed ?? 0}
                            isHighlight
                        />
                        <StatsCard
                            label="Failed"
                            value={runs?.failed ?? 0}
                            isDanger={!!runs?.failed && runs.failed > 0}
                        />
                        <StatsCard label="Cancelled" value={runs?.cancelled ?? 0} />
                    </div>
                </div>
            )}

            {/* ── Top failing automations ── */}
            {!isLoading &&
                stats?.runs?.topFailing &&
                stats.runs.topFailing.length > 0 && (
                    <div>
                        <div className="mb-4 flex items-center justify-between gap-2">
                            <h2 className="text-base font-semibold text-foreground">
                                Top failing automations ({window})
                            </h2>
                            <Link
                                to="/activity"
                                search={{ status: 'failed' } as never}
                                className="text-xs font-medium text-primary hover:underline"
                            >
                                See all failures →
                            </Link>
                        </div>
                        <Card className="border border-border/80 bg-surface p-4">
                            <Table variant="secondary">
                                <Table.ScrollContainer>
                                    <Table.Content
                                        aria-label="Top failing automations"
                                        className="min-w-[640px]"
                                    >
                                        <Table.Header>
                                            <Table.Column isRowHeader>Automation ID</Table.Column>
                                            <Table.Column className="w-[116px] min-w-[116px] max-w-[116px] text-right">
                                                Failed runs
                                            </Table.Column>
                                        </Table.Header>
                                        <Table.Body>
                                            {stats.runs.topFailing.slice(0, 6).map((row) => (
                                                <Table.Row key={row.workflowId} id={row.workflowId}>
                                                    <Table.Cell>
                                                        <code className="rounded bg-foreground-50 px-2 py-1 text-xs">
                                                            {row.workflowId.slice(0, 12)}…
                                                        </code>
                                                    </Table.Cell>
                                                    <Table.Cell className="w-[116px] min-w-[116px] max-w-[116px] text-right">
                                                        <span className="font-semibold text-danger">
                                                            {row.failedCount}
                                                        </span>
                                                    </Table.Cell>
                                                </Table.Row>
                                            ))}
                                        </Table.Body>
                                    </Table.Content>
                                </Table.ScrollContainer>
                            </Table>
                        </Card>
                    </div>
                )}
        </div>
    )
}
