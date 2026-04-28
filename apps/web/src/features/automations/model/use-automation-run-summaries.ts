import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { apiClient } from '#/lib/api/core/client'
import type { Workflow, WorkflowRun } from '#/lib/api/types/contracts'

export type AutomationRunSummary = {
    latestRun: WorkflowRun | null
    recentRuns: number
    completedRuns: number
    failedRuns: number
    loading: boolean
    error: string | null
}

type RunSummariesByWorkflowId = Record<string, AutomationRunSummary>

const EMPTY_SUMMARY: AutomationRunSummary = {
    latestRun: null,
    recentRuns: 0,
    completedRuns: 0,
    failedRuns: 0,
    loading: false,
    error: null,
}

function summarizeRuns(runs: WorkflowRun[]): AutomationRunSummary {
    return {
        latestRun: runs[0] ?? null,
        recentRuns: runs.length,
        completedRuns: runs.filter((run) => run.status === 'completed').length,
        failedRuns: runs.filter((run) => run.status === 'failed').length,
        loading: false,
        error: null,
    }
}

export function getAutomationRunSummary(
    summaries: RunSummariesByWorkflowId,
    workflowId: string,
): AutomationRunSummary {
    return summaries[workflowId] ?? EMPTY_SUMMARY
}

export function useAutomationRunSummaries(workflows: Workflow[]) {
    const [summaries, setSummaries] = useState<RunSummariesByWorkflowId>({})
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const requestIdRef = useRef(0)

    const workflowIds = useMemo(
        () => workflows.map((workflow) => workflow.id).join('|'),
        [workflows],
    )

    const refetch = useCallback(async () => {
        const requestId = ++requestIdRef.current

        if (workflows.length === 0) {
            setSummaries({})
            setLoading(false)
            setError(null)
            return
        }

        setLoading(true)
        setError(null)
        setSummaries((current) => {
            const next: RunSummariesByWorkflowId = {}
            for (const workflow of workflows) {
                next[workflow.id] = {
                    ...(current[workflow.id] ?? EMPTY_SUMMARY),
                    loading: true,
                    error: null,
                }
            }
            return next
        })

        const entries = await Promise.all(
            workflows.map(async (workflow) => {
                try {
                    const result = await apiClient.listRuns(workflow.id, {
                        limit: 10,
                        offset: 0,
                    })
                    return [workflow.id, summarizeRuns(result.runs)] as const
                } catch {
                    return [
                        workflow.id,
                        {
                            ...EMPTY_SUMMARY,
                            error: 'Unable to load recent activity.',
                        },
                    ] as const
                }
            }),
        )

        if (requestIdRef.current !== requestId) return

        const next = Object.fromEntries(entries)
        setSummaries(next)
        setLoading(false)
        setError(
            entries.some(([, summary]) => summary.error)
                ? 'Some automation activity could not be loaded.'
                : null,
        )
    }, [workflowIds, workflows])

    useEffect(() => {
        void refetch()
    }, [refetch])

    return { summaries, loading, error, refetch }
}