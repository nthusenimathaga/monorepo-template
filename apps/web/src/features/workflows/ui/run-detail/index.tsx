import { useState } from 'react'
import { Button, Card } from '@heroui/react'
import { useNavigate } from '@tanstack/react-router'
import type {
    RunStatus,
    WorkflowRunStep,
    WorkflowRunLog,
} from '#/lib/api/types/contracts'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import { Breadcrumbs } from '#/components/breadcrumbs'
import { useWorkflow } from '../../model/use-workflow'
import { useWorkflowRun } from '../../model/use-workflow-run'
import { formatJsonForDisplay } from '../../lib/redact'
import { StepOutputAiAgent } from './step-output-ai-agent'
import { StepOutputSendMessage } from './step-output-send-message'
import { StepOutputApiCall } from './step-output-api-call'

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

function JsonBlock({ value }: { value: unknown }) {
    const formatted = formatJsonForDisplay(value)
    return (
        <pre className="overflow-x-auto rounded-md bg-muted/10 px-3 py-2.5 font-mono text-xs text-black">
            {formatted ?? 'null'}
        </pre>
    )
}

function TypedStepOutput({ step }: { step: WorkflowRunStep }) {
    switch (step.stepType) {
        case 'ai_agent':
            return <StepOutputAiAgent output={step.output} />
        case 'send_message':
            return <StepOutputSendMessage output={step.output} />
        case 'api_call':
            return <StepOutputApiCall output={step.output} />
        default:
            return <JsonBlock value={step.output} />
    }
}

function StepRow({ step }: { step: WorkflowRunStep }) {
    const [open, setOpen] = useState(false)

    return (
        <div className="border-b border-border/40 last:border-0">
            <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left hover:bg-muted/5"
            >
                <div className="flex items-center gap-3">
                    <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase tracking-[0.1em] ${runStatusTone(step.status)}`}
                    >
                        {step.status}
                    </span>
                    <span className="font-mono text-xs text-black">{step.stepId}</span>
                    <span className="text-xs text-muted">{step.stepType}</span>
                    {step.attempt > 1 && (
                        <span className="text-xs text-muted">attempt {step.attempt}</span>
                    )}
                </div>
                <span className="shrink-0 text-xs text-muted">{open ? '▲' : '▼'}</span>
            </button>

            {open && (
                <div className="flex flex-col gap-3 px-4 pb-4 pt-1">
                    {step.error && (
                        <div>
                            <p className="mb-1 text-xs font-semibold uppercase tracking-[0.1em] text-danger">
                                Error
                            </p>
                            <p className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">
                                {step.error}
                            </p>
                        </div>
                    )}
                    {step.input !== undefined && (
                        <div>
                            <p className="mb-1 text-xs font-semibold uppercase tracking-[0.1em] text-muted">
                                Input
                            </p>
                            <JsonBlock value={step.input} />
                        </div>
                    )}
                    {step.output !== undefined && (
                        <div>
                            <p className="mb-1 text-xs font-semibold uppercase tracking-[0.1em] text-muted">
                                Output
                            </p>
                            <TypedStepOutput step={step} />
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}

function LogLine({ log }: { log: WorkflowRunLog }) {
    const levelColor =
        log.level === 'error'
            ? 'text-danger'
            : log.level === 'warn'
                ? 'text-warning'
                : 'text-muted'

    return (
        <div className="flex gap-3 border-b border-border/20 px-3 py-1.5 last:border-0">
            <span className="shrink-0 font-mono text-xs text-muted/60">
                {new Date(log.createdAt).toLocaleTimeString()}
            </span>
            <span
                className={`w-10 shrink-0 font-mono text-xs font-semibold uppercase ${levelColor}`}
            >
                {log.level}
            </span>
            <span className="font-mono text-xs text-black">{log.message}</span>
        </div>
    )
}

function useCopyToClipboard() {
    const [copied, setCopied] = useState(false)
    const copy = (text: string) => {
        void navigator.clipboard.writeText(text).then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
        })
    }
    return { copy, copied }
}

function downloadJson(filename: string, data: unknown) {
    const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
}

export function RunDetail({
    workflowId,
    runId,
}: {
    workflowId: string
    runId: string
}) {
    const navigate = useNavigate()
    const { run, steps, logs, loading, error, refetch } = useWorkflowRun(runId)
    const { workflow } = useWorkflow(workflowId)
    const { copy, copied } = useCopyToClipboard()

    if (loading) {
        return (
            <div className="mx-auto w-full max-w-5xl">
                <p className="text-sm uppercase tracking-[0.14em] text-muted">
                    Loading run...
                </p>
            </div>
        )
    }

    if (error || !run) {
        return (
            <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
                <ThemedAlert
                    status="danger"
                    title="Run unavailable"
                    description={error ?? 'Run not found.'}
                />
                <Button
                    variant="outline"
                    className="w-fit"
                    onPress={() =>
                        void navigate({
                            to: '/activity',
                            search: { automationId: workflowId },
                        })
                    }
                >
                    Back to activity
                </Button>
            </div>
        )
    }

    const runJson = { run, steps, logs }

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
                    { label: `Run ${run.id.slice(0, 8)}` },
                ]}
            />
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-1">
                    <h1 className="font-display text-3xl font-extrabold text-black">
                        Run trace
                    </h1>
                    <p className="font-mono text-xs text-muted">{run.id}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        variant="outline"
                        size="sm"
                        onPress={() => copy(JSON.stringify(runJson, null, 2))}
                    >
                        {copied ? 'Copied!' : 'Copy as JSON'}
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        onPress={() =>
                            downloadJson(`run-${run.id}-logs.json`, { run, logs })
                        }
                    >
                        Download logs
                    </Button>
                    <Button variant="outline" onPress={() => void refetch()}>
                        Refresh
                    </Button>
                    <Button
                        variant="outline"
                        onPress={() =>
                            void navigate({
                                to: '/activity',
                                search: { automationId: workflowId },
                            })
                        }
                    >
                        Back to activity
                    </Button>
                </div>
            </div>

            {/* Metadata */}
            <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                <Card.Header className="p-0 pb-4">
                    <Card.Title className="text-base font-semibold text-black">
                        Metadata
                    </Card.Title>
                </Card.Header>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
                    {[
                        {
                            label: 'Status',
                            value: (
                                <span
                                    className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase tracking-[0.1em] ${runStatusTone(run.status)}`}
                                >
                                    {run.status}
                                </span>
                            ),
                        },
                        { label: 'Trigger', value: run.triggerType },
                        {
                            label: 'Started',
                            value: run.startedAt
                                ? new Date(run.startedAt).toLocaleString()
                                : '—',
                        },
                        {
                            label: 'Completed',
                            value: run.completedAt
                                ? new Date(run.completedAt).toLocaleString()
                                : '—',
                        },
                    ].map(({ label, value }) => (
                        <div key={label}>
                            <dt className="mb-0.5 text-xs font-semibold uppercase tracking-[0.1em] text-muted">
                                {label}
                            </dt>
                            <dd className="text-black">{value}</dd>
                        </div>
                    ))}
                </dl>
            </Card>

            {/* Steps */}
            <Card className="border border-border/80 bg-surface">
                <Card.Header className="border-b border-border/60 p-4 sm:p-5">
                    <Card.Title className="text-base font-semibold text-black">
                        Steps ({steps.length})
                    </Card.Title>
                </Card.Header>
                {steps.length === 0 ? (
                    <p className="px-4 py-6 text-sm text-muted">
                        No step data recorded for this run.
                    </p>
                ) : (
                    steps.map((step) => <StepRow key={step.id} step={step} />)
                )}
            </Card>

            {/* Logs */}
            <Card className="border border-border/80 bg-surface">
                <Card.Header className="border-b border-border/60 p-4 sm:p-5">
                    <Card.Title className="text-base font-semibold text-black">
                        Logs ({logs.length})
                    </Card.Title>
                </Card.Header>
                {logs.length === 0 ? (
                    <p className="px-4 py-6 text-sm text-muted">
                        No logs recorded for this run.
                    </p>
                ) : (
                    <div className="max-h-96 overflow-y-auto bg-background/50">
                        {logs.map((log) => (
                            <LogLine key={log.id} log={log} />
                        ))}
                    </div>
                )}
            </Card>
        </div>
    )
}
