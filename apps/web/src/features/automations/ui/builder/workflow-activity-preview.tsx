import { useMemo, useState } from 'react'
import { Button, Modal } from '@heroui/react'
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

    const selectedTrace = filteredItems.find((item) => item.run.id === traceRunId) ?? null

    return (
        <>
            <Button variant="outline" className="h-10" onPress={() => setModalOpen(true)}>
                View activities
            </Button>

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