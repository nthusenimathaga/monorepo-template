import { useMemo, useState } from 'react'
import { Button, Card, Modal } from '@heroui/react'
import {
    applyActivityFilters,
    type ActivityFilters,
} from '#/features/activity/lib/activity-filters'
import { useActivity } from '#/features/activity/model/use-activity'
import { ActivityRunTraceModal } from '#/features/activity/ui/activity-run-trace-modal'
import { ActivityTimeline } from '#/features/activity/ui/activity-timeline'

export function WorkflowActivityPreview({
    automationId,
    automationName,
}: {
    automationId: string
    automationName: string
}) {
    const { items, loading, error, workflowOptions, refetch } = useActivity({
        automationId,
        limitPerWorkflow: 8,
    })
    const [filters, setFilters] = useState<ActivityFilters>({ automationId })
    const [modalOpen, setModalOpen] = useState(false)
    const [traceRunId, setTraceRunId] = useState<string | null>(null)

    const filteredItems = useMemo(
        () => applyActivityFilters(items, filters),
        [items, filters],
    )

    const previewItems = filteredItems.slice(0, 5)
    const selectedTrace = filteredItems.find((item) => item.run.id === traceRunId) ?? null

    return (
        <>
            <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                <Card.Header className="flex flex-wrap items-center justify-between gap-3 p-0">
                    <div>
                        <Card.Title className="text-xl font-bold text-foreground">
                            Recent activity
                        </Card.Title>
                        <Card.Description className="mt-1 text-sm text-muted">
                            Review the latest runs without leaving the builder.
                        </Card.Description>
                    </div>
                    <Button variant="outline" onPress={() => setModalOpen(true)}>
                        View activity
                    </Button>
                </Card.Header>
                <Card.Content className="mt-4 flex flex-col gap-3 p-0">
                    {loading ? (
                        <p className="text-sm uppercase tracking-[0.14em] text-muted">
                            Loading recent activity…
                        </p>
                    ) : null}
                    {!loading && previewItems.length === 0 ? (
                        <p className="text-sm text-muted">
                            No runs yet. Trigger the automation to populate the activity feed.
                        </p>
                    ) : null}
                    {previewItems.map((item) => (
                        <div
                            key={item.run.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-background px-4 py-3"
                        >
                            <div>
                                <p className="font-semibold text-foreground">{item.workflowName}</p>
                                <p className="text-sm text-muted">
                                    {new Date(item.run.startedAt ?? item.run.createdAt).toLocaleString()}
                                </p>
                            </div>
                            <div className="flex items-center gap-2">
                                <span className="inline-flex rounded-full border border-border bg-muted/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                                    {item.run.status}
                                </span>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onPress={() => setTraceRunId(item.run.id)}
                                >
                                    View trace
                                </Button>
                            </div>
                        </div>
                    ))}
                </Card.Content>
            </Card>

            <Modal>
                <Modal.Backdrop isOpen={modalOpen} onOpenChange={setModalOpen} variant="blur">
                    <Modal.Container size="cover" scroll="inside">
                        <Modal.Dialog aria-label="Automation activity" className="max-w-6xl">
                            <Modal.CloseTrigger />
                            <Modal.Header>
                                <div>
                                    <Modal.Heading>{automationName} activity</Modal.Heading>
                                    <p className="mt-1 text-sm text-muted">
                                        Filter runs, inspect failures, and open traces without leaving the builder.
                                    </p>
                                </div>
                            </Modal.Header>
                            <Modal.Body className="relative overflow-visible">
                                <ActivityTimeline
                                    items={filteredItems}
                                    filters={filters}
                                    loading={loading}
                                    error={error}
                                    workflowOptions={workflowOptions}
                                    workflowName={automationName}
                                    onChangeFilters={(nextFilters) =>
                                        setFilters({ ...nextFilters, automationId })
                                    }
                                    onClearWorkflowFilter={() => setFilters({ automationId })}
                                    onViewTrace={(item) => setTraceRunId(item.run.id)}
                                    onRefresh={refetch}
                                    compact
                                />
                            </Modal.Body>
                            <Modal.Footer>
                                <Button variant="secondary" slot="close">
                                    Close
                                </Button>
                            </Modal.Footer>
                        </Modal.Dialog>
                    </Modal.Container>
                </Modal.Backdrop>
            </Modal>

            <ActivityRunTraceModal
                workflowName={selectedTrace?.workflowName ?? automationName}
                runId={traceRunId}
                isOpen={traceRunId !== null}
                onOpenChange={(isOpen) => {
                    if (!isOpen) setTraceRunId(null)
                }}
            />
        </>
    )
}