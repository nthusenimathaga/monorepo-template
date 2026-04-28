import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Card } from '@heroui/react'
import { useNavigate } from '@tanstack/react-router'
import type { Collection, TenantSecret, WorkflowVersion } from '#/lib/api/types/contracts'
import { Breadcrumbs } from '#/components/breadcrumbs'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import { usePermissions } from '#/features/auth/model/use-permissions'
import { apiClient } from '#/lib/api/core/client'
import { getApiErrorMessage } from '#/lib/api/core/errors'
import {
    dagToStepDrafts,
    validateAndSerialize,
    type StepDraft,
    type StepIssue,
    type StepType,
} from '#/features/workflows/lib/dag-draft'
import { useWorkflow } from '#/features/workflows/model/use-workflow'
import { BuilderCanvas } from './builder-canvas'
import { BuilderRightPanel } from './builder-right-panel'
import { NodeTypePicker } from './node-type-picker'
import { WorkflowActivityPreview } from './workflow-activity-preview'
import { insertStepAfter } from '../../lib/canvas-utils'
import 'reactflow/dist/style.css'

function latestVersion(versions: WorkflowVersion[]): WorkflowVersion | null {
    if (versions.length === 0) return null
    return [...versions].sort((left, right) => right.version - left.version)[0] ?? null
}

export function BuilderPage({ automationId }: { automationId: string }) {
    const navigate = useNavigate()
    const { has } = usePermissions()
    const { workflow, versions, loading, error, refetch } = useWorkflow(automationId)

    const [steps, setSteps] = useState<StepDraft[]>([])
    const [selectedStepId, setSelectedStepId] = useState<string | null>(null)
    const [stepIssues, setStepIssues] = useState<StepIssue[]>([])
    const [actionError, setActionError] = useState<string | null>(null)
    const [successNotice, setSuccessNotice] = useState<string | null>(null)
    const [savingDraft, setSavingDraft] = useState(false)
    const [runningNow, setRunningNow] = useState(false)

    const [collections, setCollections] = useState<Collection[]>([])
    const [secrets, setSecrets] = useState<TenantSecret[]>([])

    const [nodePickerOpen, setNodePickerOpen] = useState(false)
    const [insertAfterStepId, setInsertAfterStepId] = useState<string | null>(null)

    const initializedFromWorkflow = useRef(false)

    const canSave = has('workflows:create')
    const canRun = has('workflows:trigger')

    useEffect(() => {
        let cancelled = false

        apiClient
            .listCollections()
            .then((result) => {
                if (!cancelled) setCollections(result.collections)
            })
            .catch(() => {
                // Best effort only for picker data.
            })

        apiClient
            .listSecrets()
            .then((result) => {
                if (!cancelled) setSecrets(result.secrets)
            })
            .catch(() => {
                // Best effort only for picker data.
            })

        return () => {
            cancelled = true
        }
    }, [])

    useEffect(() => {
        if (loading || initializedFromWorkflow.current) return

        const latest = latestVersion(versions)
        const fromDag = latest ? dagToStepDrafts(latest.dag) : null
        const nextSteps = fromDag ?? []
        setSteps(nextSteps)
        setSelectedStepId(nextSteps[0]?.id ?? null)
        initializedFromWorkflow.current = true
    }, [loading, versions])

    const selectedStep = useMemo(
        () => steps.find((step) => step.id === selectedStepId) ?? null,
        [selectedStepId, steps],
    )

    const stepIdsWithErrors = useMemo(() => {
        const ids = new Set<string>()
        for (const issue of stepIssues) ids.add(issue.stepId)
        return ids
    }, [stepIssues])

    const updateSelectedStep = (patch: Partial<StepDraft>) => {
        if (!selectedStepId) return
        setSteps((prev) =>
            prev.map((step) =>
                step.id === selectedStepId ? { ...step, ...patch } : step,
            ),
        )
        setActionError(null)
        setSuccessNotice(null)
    }

    const removeSelectedStep = () => {
        if (!selectedStepId) return

        const deletingStepId = selectedStepId
        let nextSelectedStepId: string | null = null
        setSteps((prev) => {
            const filtered = prev.filter((step) => step.id !== deletingStepId)
            nextSelectedStepId = filtered[0]?.id ?? null
            return filtered.map((step) => ({
                ...step,
                dependsOn: step.dependsOn.filter((dependencyId) => dependencyId !== deletingStepId),
            }))
        })

        setSelectedStepId((prev) => (prev === deletingStepId ? nextSelectedStepId : prev))
    }

    const openNodePicker = (afterStepId: string | null) => {
        setInsertAfterStepId(afterStepId)
        setNodePickerOpen(true)
    }

    const addStepFromPicker = (type: StepType) => {
        const { nextSteps, createdStepId } = insertStepAfter(
            steps,
            type,
            insertAfterStepId,
        )

        setSteps(nextSteps)
        setSelectedStepId(createdStepId)
        setNodePickerOpen(false)
        setInsertAfterStepId(null)
        setActionError(null)
        setSuccessNotice(null)
    }

    const saveDraft = async () => {
        setActionError(null)
        setSuccessNotice(null)
        setStepIssues([])

        const validation = validateAndSerialize({ steps })
        if (!validation.ok) {
            setStepIssues(validation.stepIssues)
            setActionError(validation.globalError ?? 'Fix step validation errors before saving.')
            const firstIssue = validation.stepIssues[0]
            if (firstIssue?.stepId) setSelectedStepId(firstIssue.stepId)
            return
        }

        setSavingDraft(true)
        try {
            await apiClient.createVersion(automationId, validation.dag)
            setSuccessNotice('Draft version saved successfully.')
            await refetch()
        } catch (err) {
            setActionError(getApiErrorMessage(err, 'Unable to save draft right now.'))
        } finally {
            setSavingDraft(false)
        }
    }

    const runNow = async () => {
        setActionError(null)
        setSuccessNotice(null)
        setRunningNow(true)

        try {
            const result = await apiClient.triggerWorkflow(automationId, {})
            void navigate({
                to: '/activity/$runId',
                params: { runId: result.runId },
                search: { automationId },
            })
        } catch (err) {
            setActionError(getApiErrorMessage(err, 'Unable to run this automation right now.'))
        } finally {
            setRunningNow(false)
        }
    }

    if (loading) {
        return <p className="text-sm uppercase tracking-[0.12em] text-muted">Loading automation…</p>
    }

    if (error || !workflow) {
        return (
            <div className="flex flex-col gap-3">
                <ThemedAlert
                    status="danger"
                    title="Automation unavailable"
                    description={error ?? 'Unable to load this automation.'}
                />
                <Button variant="outline" className="w-fit" onPress={() => void navigate({ to: '/automations' })}>
                    Back to automations
                </Button>
            </div>
        )
    }

    return (
        <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
            <Breadcrumbs
                items={[
                    { label: 'Automations', to: '/automations' },
                    { label: workflow.name },
                ]}
            />

            <Card className="border border-border/80 bg-surface p-4 sm:p-5">
                <Card.Content className="flex flex-wrap items-center justify-between gap-3 p-0">
                    <div>
                        <h1 className="font-display text-2xl font-extrabold text-black sm:text-3xl">
                            {workflow.name}
                        </h1>
                        <p className="text-sm text-muted">Builder canvas</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <Button
                            variant="outline"
                            onPress={() => void runNow()}
                            isDisabled={!canRun || runningNow}
                        >
                            {runningNow ? 'Running…' : 'Run now'}
                        </Button>
                        <Button
                            variant="primary"
                            onPress={() => void saveDraft()}
                            isDisabled={!canSave || savingDraft || steps.length === 0}
                        >
                            {savingDraft ? 'Saving…' : 'Save draft'}
                        </Button>
                    </div>
                </Card.Content>
            </Card>

            {actionError ? (
                <ThemedAlert status="danger" title="Action failed" description={actionError} />
            ) : null}
            {successNotice ? (
                <ThemedAlert status="success" title="Saved" description={successNotice} />
            ) : null}

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
                <BuilderCanvas
                    steps={steps}
                    selectedStepId={selectedStepId}
                    stepIdsWithErrors={stepIdsWithErrors}
                    onSelectStep={setSelectedStepId}
                    onOpenPicker={openNodePicker}
                />

                <BuilderRightPanel
                    step={selectedStep}
                    allSteps={steps}
                    stepIssues={stepIssues}
                    collections={collections}
                    secrets={secrets}
                    onChange={updateSelectedStep}
                    onDelete={removeSelectedStep}
                />
            </div>

            <WorkflowActivityPreview
                automationId={automationId}
                automationName={workflow.name}
            />

            <NodeTypePicker
                open={nodePickerOpen}
                onClose={() => {
                    setNodePickerOpen(false)
                    setInsertAfterStepId(null)
                }}
                onSelect={addStepFromPicker}
            />
        </div>
    )
}
