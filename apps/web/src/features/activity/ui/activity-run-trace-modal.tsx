import { Button, Card, Modal } from '@heroui/react'
import type { RunStatus, WorkflowRunStep, WorkflowRunLog } from '#/lib/api/types/contracts'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import { useWorkflowRun } from '#/features/workflows/model/use-workflow-run'

function runStatusTone(status: RunStatus) {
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

function JsonBlock({ value }: { value: unknown }) {
    return (
        <pre className="overflow-x-auto rounded-xl bg-background px-3 py-2.5 font-mono text-xs text-foreground">
            {JSON.stringify(value ?? null, null, 2)}
        </pre>
    )
}

function TraceStep({ step }: { step: WorkflowRunStep }) {
    return (
        <div className="rounded-2xl border border-border/70 bg-background p-3">
            <div className="flex flex-wrap items-center gap-2">
                <span
                    className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] ${runStatusTone(step.status)}`}
                >
                    {step.status}
                </span>
                <span className="font-mono text-xs text-foreground">{step.stepId}</span>
                <span className="text-xs text-muted">{step.stepType}</span>
            </div>
            {step.error ? (
                <p className="mt-3 rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">
                    {step.error}
                </p>
            ) : null}
            {step.output !== undefined ? (
                <div className="mt-3">
                    <p className="mb-1 text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                        Output
                    </p>
                    <JsonBlock value={step.output} />
                </div>
            ) : null}
        </div>
    )
}

function TraceLog({ log }: { log: WorkflowRunLog }) {
    return (
        <div className="flex gap-3 border-b border-border/30 px-3 py-2 last:border-0">
            <span className="shrink-0 font-mono text-[11px] text-muted">
                {new Date(log.createdAt).toLocaleTimeString()}
            </span>
            <span className="w-12 shrink-0 text-[11px] font-semibold uppercase text-muted">
                {log.level}
            </span>
            <span className="font-mono text-xs text-foreground">{log.message}</span>
        </div>
    )
}

export function ActivityRunTraceModal({
    workflowName,
    runId,
    isOpen,
    onOpenChange,
}: {
    workflowName: string
    runId: string | null
    isOpen: boolean
    onOpenChange: (isOpen: boolean) => void
}) {
    const { run, steps, logs, loading, error, refetch } = useWorkflowRun(runId ?? '')

    return (
        <Modal>
            <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange} variant="blur">
                <Modal.Container size="cover" scroll="inside">
                    <Modal.Dialog aria-label="Run trace" className="max-w-5xl">
                        <Modal.CloseTrigger />
                        <Modal.Header>
                            <div>
                                <Modal.Heading>Run trace</Modal.Heading>
                                <p className="mt-1 text-sm text-muted">{workflowName}</p>
                            </div>
                        </Modal.Header>
                        <Modal.Body className="relative flex flex-col gap-4 overflow-visible">
                            {loading ? (
                                <p className="text-sm uppercase tracking-[0.14em] text-muted">
                                    Loading run trace…
                                </p>
                            ) : null}

                            {!loading && error ? (
                                <ThemedAlert
                                    status="danger"
                                    title="Run unavailable"
                                    description={error}
                                />
                            ) : null}

                            {!loading && run ? (
                                <>
                                    <Card className="border border-border/80 bg-surface p-5">
                                        <Card.Content className="grid gap-4 p-0 sm:grid-cols-4">
                                            <div>
                                                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                                                    Status
                                                </p>
                                                <span
                                                    className={`mt-2 inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] ${runStatusTone(run.status)}`}
                                                >
                                                    {run.status}
                                                </span>
                                            </div>
                                            <div>
                                                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                                                    Trigger
                                                </p>
                                                <p className="mt-2 text-sm text-foreground">
                                                    {run.triggerType}
                                                </p>
                                            </div>
                                            <div>
                                                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                                                    Started
                                                </p>
                                                <p className="mt-2 text-sm text-foreground">
                                                    {run.startedAt
                                                        ? new Date(run.startedAt).toLocaleString()
                                                        : '—'}
                                                </p>
                                            </div>
                                            <div>
                                                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                                                    Completed
                                                </p>
                                                <p className="mt-2 text-sm text-foreground">
                                                    {run.completedAt
                                                        ? new Date(run.completedAt).toLocaleString()
                                                        : '—'}
                                                </p>
                                            </div>
                                        </Card.Content>
                                    </Card>

                                    <Card className="border border-border/80 bg-surface">
                                        <Card.Header className="border-b border-border/60 p-4">
                                            <Card.Title className="text-base font-semibold text-foreground">
                                                Steps ({steps.length})
                                            </Card.Title>
                                        </Card.Header>
                                        <Card.Content className="flex flex-col gap-3 p-4">
                                            {steps.length === 0 ? (
                                                <p className="text-sm text-muted">
                                                    No step data recorded for this run.
                                                </p>
                                            ) : (
                                                steps.map((step) => (
                                                    <TraceStep key={step.id} step={step} />
                                                ))
                                            )}
                                        </Card.Content>
                                    </Card>

                                    <Card className="border border-border/80 bg-surface">
                                        <Card.Header className="border-b border-border/60 p-4">
                                            <Card.Title className="text-base font-semibold text-foreground">
                                                Logs ({logs.length})
                                            </Card.Title>
                                        </Card.Header>
                                        <Card.Content className="max-h-72 overflow-y-auto p-0">
                                            {logs.length === 0 ? (
                                                <p className="p-4 text-sm text-muted">
                                                    No logs recorded for this run.
                                                </p>
                                            ) : (
                                                logs.map((log) => (
                                                    <TraceLog key={log.id} log={log} />
                                                ))
                                            )}
                                        </Card.Content>
                                    </Card>
                                </>
                            ) : null}
                        </Modal.Body>
                        <Modal.Footer>
                            <Button variant="secondary" slot="close">
                                Close
                            </Button>
                            <Button variant="outline" onPress={() => void refetch()}>
                                Refresh
                            </Button>
                        </Modal.Footer>
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    )
}