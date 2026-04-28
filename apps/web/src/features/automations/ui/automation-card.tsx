import { Button, Card, Tooltip } from '@heroui/react'
import {
    Copy,
    Pencil,
    Play,
    Trash2,
} from 'lucide-react'
import type { Workflow } from '#/lib/api/types/contracts'
import type { AutomationRunSummary } from '../model/use-automation-run-summaries'

type AutomationCardProps = {
    workflow: Workflow
    summary: AutomationRunSummary
    isBusy?: boolean
    canRun: boolean
    canDuplicate: boolean
    canDelete: boolean
    onOpen: (workflow: Workflow) => void
    onRun: (workflow: Workflow) => void
    onDuplicate: (workflow: Workflow) => void
    onDelete: (workflow: Workflow) => void
}

function statusTone(status: Workflow['status']) {
    if (status === 'active') return 'border-success/30 bg-success/10 text-success'
    if (status === 'archived') return 'border-warning/30 bg-warning/10 text-warning'
    return 'border-border bg-surface-secondary text-muted'
}

function statusLabel(status: Workflow['status']) {
    if (status === 'archived') return 'Paused'
    if (status === 'active') return 'Active'
    return 'Draft'
}

function formatRelativeTime(iso?: string | null) {
    if (!iso) return 'Never'

    const timestamp = new Date(iso).getTime()
    if (Number.isNaN(timestamp)) return 'Unknown'

    const seconds = Math.round((timestamp - Date.now()) / 1000)
    const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
    const ranges: Array<[Intl.RelativeTimeFormatUnit, number]> = [
        ['year', 31_536_000],
        ['month', 2_592_000],
        ['week', 604_800],
        ['day', 86_400],
        ['hour', 3_600],
        ['minute', 60],
    ]

    for (const [unit, secondsInUnit] of ranges) {
        if (Math.abs(seconds) >= secondsInUnit) {
            return formatter.format(Math.round(seconds / secondsInUnit), unit)
        }
    }

    return formatter.format(seconds, 'second')
}

function lastRunTime(summary: AutomationRunSummary) {
    return summary.latestRun?.startedAt ?? summary.latestRun?.createdAt ?? null
}

function ActionTooltip({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <Tooltip delay={200}>
            {children}
            <Tooltip.Content showArrow>
                <Tooltip.Arrow />
                <p>{label}</p>
            </Tooltip.Content>
        </Tooltip>
    )
}

export function AutomationCard({
    workflow,
    summary,
    isBusy = false,
    canRun,
    canDuplicate,
    canDelete,
    onOpen,
    onRun,
    onDuplicate,
    onDelete,
}: AutomationCardProps) {
    const successfulRuns = summary.completedRuns
    const hasErrors = summary.failedRuns > 0
    const isPaused = workflow.status === 'archived'

    return (
        <Card
            className="group flex min-h-[236px] border border-border/80 bg-surface p-4 transition-colors hover:border-foreground/30 hover:bg-white focus-within:border-foreground/30"
            role="article"
            aria-labelledby={`automation-${workflow.id}-title`}
        >
            <div
                role="button"
                tabIndex={0}
                className="flex flex-1 cursor-pointer flex-col outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                onClick={() => onOpen(workflow)}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        onOpen(workflow)
                    }
                }}
            >
                <Card.Header className="flex items-start justify-between gap-3 p-0">
                    <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                            <span
                                className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] ${statusTone(workflow.status)}`}
                            >
                                {statusLabel(workflow.status)}
                            </span>
                            {hasErrors ? (
                                <span className="inline-flex rounded-full border border-danger/30 bg-danger/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-danger">
                                    {summary.failedRuns} error{summary.failedRuns === 1 ? '' : 's'}
                                </span>
                            ) : null}
                        </div>
                        <Card.Title
                            id={`automation-${workflow.id}-title`}
                            className="line-clamp-2 text-base font-bold leading-5 text-black"
                        >
                            {workflow.name}
                        </Card.Title>
                    </div>
                </Card.Header>

                <Card.Content className="mt-3 flex flex-1 flex-col gap-4 p-0">
                    <p className="line-clamp-2 min-h-10 text-sm leading-5 text-muted">
                        {workflow.description || 'No description yet.'}
                    </p>

                    <dl className="grid grid-cols-2 gap-3 text-sm">
                        <div>
                            <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                                Last run
                            </dt>
                            <dd className="mt-1 font-medium text-foreground">
                                {summary.loading ? 'Loading...' : formatRelativeTime(lastRunTime(summary))}
                            </dd>
                        </div>
                        <div>
                            <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                                Recent
                            </dt>
                            <dd className="mt-1 font-medium text-foreground">
                                {summary.loading
                                    ? 'Loading...'
                                    : `${successfulRuns}/${summary.recentRuns || 10} succeeded`}
                            </dd>
                        </div>
                    </dl>

                    {summary.error ? (
                        <p className="text-xs font-medium text-danger">{summary.error}</p>
                    ) : null}
                </Card.Content>
            </div>

            <Card.Footer className="mt-5 flex flex-wrap items-center justify-between gap-2 p-0">
                <Button
                    variant="outline"
                    size="sm"
                    onPress={() => onOpen(workflow)}
                    aria-label={`Open ${workflow.name}`}
                >
                    <Pencil size={15} />
                    Edit
                </Button>
                <div className="flex items-center gap-1 opacity-100 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                    <ActionTooltip label={isPaused ? 'Paused automations cannot be run' : 'Run now'}>
                        <Button
                            isIconOnly
                            size="sm"
                            variant="tertiary"
                            isDisabled={!canRun || isBusy || isPaused}
                            onPress={() => onRun(workflow)}
                            aria-label={`Run ${workflow.name} now`}
                        >
                            <Play size={15} />
                        </Button>
                    </ActionTooltip>
                    <ActionTooltip label="Duplicate">
                        <Button
                            isIconOnly
                            size="sm"
                            variant="tertiary"
                            isDisabled={!canDuplicate || isBusy}
                            onPress={() => onDuplicate(workflow)}
                            aria-label={`Duplicate ${workflow.name}`}
                        >
                            <Copy size={15} />
                        </Button>
                    </ActionTooltip>
                    {canDelete ? (
                        <ActionTooltip label="Delete">
                            <Button
                                isIconOnly
                                size="sm"
                                variant="danger"
                                isDisabled={isBusy}
                                onPress={() => onDelete(workflow)}
                                aria-label={`Delete ${workflow.name}`}
                            >
                                <Trash2 size={15} />
                            </Button>
                        </ActionTooltip>
                    ) : null}
                </div>
            </Card.Footer>
        </Card>
    )
}