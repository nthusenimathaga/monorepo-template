import type { Workflow } from '#/lib/api/types/contracts'
import { AutomationCard } from './automation-card'
import {
    getAutomationRunSummary,
    type AutomationRunSummary,
} from '../model/use-automation-run-summaries'

type AutomationsGridProps = {
    workflows: Workflow[]
    summaries: Record<string, AutomationRunSummary>
    busyWorkflowId: string | null
    canRun: boolean
    canDuplicate: boolean
    canDelete: boolean
    onOpen: (workflow: Workflow) => void
    onRun: (workflow: Workflow) => void
    onDuplicate: (workflow: Workflow) => void
    onDelete: (workflow: Workflow) => void
}

export function AutomationsGrid({
    workflows,
    summaries,
    busyWorkflowId,
    canRun,
    canDuplicate,
    canDelete,
    onOpen,
    onRun,
    onDuplicate,
    onDelete,
}: AutomationsGridProps) {
    return (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {workflows.map((workflow) => (
                <AutomationCard
                    key={workflow.id}
                    workflow={workflow}
                    summary={getAutomationRunSummary(summaries, workflow.id)}
                    isBusy={busyWorkflowId === workflow.id}
                    canRun={canRun}
                    canDuplicate={canDuplicate}
                    canDelete={canDelete}
                    onOpen={onOpen}
                    onRun={onRun}
                    onDuplicate={onDuplicate}
                    onDelete={onDelete}
                />
            ))}
        </div>
    )
}