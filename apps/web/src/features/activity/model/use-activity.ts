import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiClient } from '#/lib/api/core/client'
import type { WorkflowRun } from '#/lib/api/types/contracts'

export type ActivityItem = {
    workflowId: string
    workflowName: string
    run: WorkflowRun
}

type UseActivityOptions = {
    automationId?: string
    limitPerWorkflow?: number
    maxWorkflows?: number
}

type UseActivityResult = {
    items: ActivityItem[]
    loading: boolean
    error: string | null
    workflowName: string | null
    workflowOptions: Array<{ value: string; label: string }>
    refetch: () => Promise<void>
}

function sortActivityItems(items: ActivityItem[]) {
    return [...items].sort((left, right) => {
        const leftTimestamp = new Date(
            left.run.startedAt ?? left.run.createdAt,
        ).getTime()
        const rightTimestamp = new Date(
            right.run.startedAt ?? right.run.createdAt,
        ).getTime()
        return rightTimestamp - leftTimestamp
    })
}

export function useActivity(
    options: UseActivityOptions = {},
): UseActivityResult {
    const automationId = options.automationId
    const limitPerWorkflow = options.limitPerWorkflow ?? 12
    const maxWorkflows = options.maxWorkflows ?? 24

    const [items, setItems] = useState<ActivityItem[]>([])
    const [workflowName, setWorkflowName] = useState<string | null>(null)
    const [workflowOptions, setWorkflowOptions] = useState<
        Array<{ value: string; label: string }>
    >([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)

    const refetch = useCallback(async () => {
        setLoading(true)
        setError(null)

        try {
            if (automationId) {
                const [workflowResult, runsResult] = await Promise.all([
                    apiClient.getWorkflow(automationId),
                    apiClient.listRuns(automationId, {
                        limit: limitPerWorkflow,
                        offset: 0,
                    }),
                ])

                const nextItems = sortActivityItems(
                    runsResult.runs.map((run) => ({
                        workflowId: workflowResult.workflow.id,
                        workflowName: workflowResult.workflow.name,
                        run,
                    })),
                )

                setItems(nextItems)
                setWorkflowName(workflowResult.workflow.name)
                setWorkflowOptions([
                    {
                        value: workflowResult.workflow.id,
                        label: workflowResult.workflow.name,
                    },
                ])
                return
            }

            const workflowList = await apiClient.listWorkflows({
                limit: maxWorkflows,
                offset: 0,
            })

            const runResults = await Promise.allSettled(
                workflowList.workflows.map(async (workflow) => {
                    const result = await apiClient.listRuns(workflow.id, {
                        limit: limitPerWorkflow,
                        offset: 0,
                    })

                    return result.runs.map((run) => ({
                        workflowId: workflow.id,
                        workflowName: workflow.name,
                        run,
                    }))
                }),
            )

            const nextItems = sortActivityItems(
                runResults.flatMap((result) =>
                    result.status === 'fulfilled' ? result.value : [],
                ),
            )

            setItems(nextItems)
            setWorkflowName(null)
            setWorkflowOptions(
                workflowList.workflows
                    .map((workflow) => ({
                        value: workflow.id,
                        label: workflow.name,
                    }))
                    .sort((left, right) => left.label.localeCompare(right.label)),
            )

            if (runResults.some((result) => result.status === 'rejected')) {
                setError('Some activity could not be loaded right now.')
            }
        } catch {
            setError('Unable to load activity right now.')
            setItems([])
            setWorkflowName(null)
            setWorkflowOptions([])
        } finally {
            setLoading(false)
        }
    }, [automationId, limitPerWorkflow, maxWorkflows])

    useEffect(() => {
        void refetch()
    }, [refetch])

    return useMemo(
        () => ({ items, loading, error, workflowName, workflowOptions, refetch }),
        [items, loading, error, workflowName, workflowOptions, refetch],
    )
}