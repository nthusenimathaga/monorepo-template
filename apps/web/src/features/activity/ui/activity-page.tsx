import { useMemo, useState } from 'react'
import {
    ActivityRunTraceModal,
} from './activity-run-trace-modal'
import {
    applyActivityFilters,
    serializeActivityFilters,
    type ActivityFilters,
} from '../lib/activity-filters'
import { useActivity } from '../model/use-activity'
import { ActivityTimeline } from './activity-timeline'

export function ActivityPage({
    filters,
    onChangeFilters,
}: {
    filters: ActivityFilters
    onChangeFilters: (filters: ActivityFilters) => void
}) {
    const { items, loading, error, workflowName, workflowOptions, refetch } =
        useActivity({ automationId: filters.automationId })
    const filteredItems = useMemo(
        () => applyActivityFilters(items, filters),
        [items, filters],
    )
    const [traceRunId, setTraceRunId] = useState<string | null>(null)

    const selectedTrace = filteredItems.find((item) => item.run.id === traceRunId) ?? null

    return (
        <div className="flex w-full flex-col gap-6">
            <ActivityTimeline
                items={filteredItems}
                filters={filters}
                loading={loading}
                error={error}
                workflowOptions={workflowOptions}
                workflowName={workflowName}
                onChangeFilters={onChangeFilters}
                onClearWorkflowFilter={() =>
                    onChangeFilters({ ...filters, automationId: undefined })
                }
                onViewTrace={(item) => setTraceRunId(item.run.id)}
                onRefresh={refetch}
            />

            <ActivityRunTraceModal
                workflowName={selectedTrace?.workflowName ?? workflowName ?? 'Automation'}
                runId={traceRunId}
                isOpen={traceRunId !== null}
                onOpenChange={(isOpen) => {
                    if (!isOpen) setTraceRunId(null)
                }}
            />
        </div>
    )
}
