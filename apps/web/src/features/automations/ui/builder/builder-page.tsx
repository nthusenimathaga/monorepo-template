import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Modal } from '@heroui/react'
import { useNavigate } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import type { Collection, TenantSecret, WorkflowVersion } from '#/lib/api/types/contracts'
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

function stepsSignature(steps: StepDraft[]): string {
    return JSON.stringify(steps)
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
    const [unsavedWarningOpen, setUnsavedWarningOpen] = useState(false)

    const [collections, setCollections] = useState<Collection[]>([])
    const [secrets, setSecrets] = useState<TenantSecret[]>([])

    const [nodePickerOpen, setNodePickerOpen] = useState(false)
    const [insertAfterStepId, setInsertAfterStepId] = useState<string | null>(null)

    const initializedFromWorkflow = useRef(false)
    const savedStepsSignature = useRef(stepsSignature([]))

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
        savedStepsSignature.current = stepsSignature(nextSteps)
        setSteps(nextSteps)
        setSelectedStepId(nextSteps[0]?.id ?? null)
        initializedFromWorkflow.current = true
    }, [loading, versions])

    const currentStepsSignature = useMemo(() => stepsSignature(steps), [steps])
    const hasUnsavedChanges = currentStepsSignature !== savedStepsSignature.current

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
            return false
        }

        setSavingDraft(true)
        try {
            await apiClient.createVersion(automationId, validation.dag)
            savedStepsSignature.current = stepsSignature(steps)
            setSuccessNotice('Draft version saved successfully.')
            await refetch()
            return true
        } catch (err) {
            setActionError(getApiErrorMessage(err, 'Unable to save draft right now.'))
            return false
        } finally {
            setSavingDraft(false)
        }
    }

    const goBackToAutomations = () => {
        void navigate({ to: '/automations' })
    }

    const requestBackToAutomations = () => {
        if (hasUnsavedChanges) {
            setUnsavedWarningOpen(true)
            return
        }

        goBackToAutomations()
    }

    const saveThenGoBack = async () => {
        const saved = await saveDraft()
        if (!saved) return
        setUnsavedWarningOpen(false)
        goBackToAutomations()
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
        return (
            <div className="flex h-full items-center justify-center text-sm uppercase tracking-[0.12em] text-muted">
                Loading automation…
            </div>
        )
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
        <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-background">
            <div className="pointer-events-none absolute left-4 top-4 z-20 flex flex-wrap gap-2">
                <div className="pointer-events-auto flex flex-wrap items-center gap-2 bg-background/95 p-1 backdrop-blur">
                    <Button
                        variant="outline"
                        className="h-10"
                        onPress={requestBackToAutomations}
                    >
                        <ArrowLeft className="size-4" />
                        Back
                    </Button>
                    <WorkflowActivityPreview
                        automationId={automationId}
                        automationName={workflow.name}
                    />
                    <Button
                        variant="outline"
                        className="h-10"
                        onPress={() => void runNow()}
                        isDisabled={!canRun || runningNow}
                    >
                        {runningNow ? 'Running…' : 'Run'}
                    </Button>
                    <Button
                        variant="primary"
                        className="h-10"
                        onPress={() => void saveDraft()}
                        isDisabled={!canSave || savingDraft || steps.length === 0}
                    >
                        {savingDraft ? 'Saving…' : 'Save'}
                    </Button>
                </div>
            </div>

            {actionError ? (
                <div className="absolute left-4 top-20 z-20 max-w-xl">
                    <ThemedAlert status="danger" title="Action failed" description={actionError} />
                </div>
            ) : null}
            {successNotice ? (
                <div className="absolute left-4 top-20 z-20 max-w-xl">
                    <ThemedAlert status="success" title="Saved" description={successNotice} />
                </div>
            ) : null}

            <div className="grid h-full min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_380px]">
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

            <NodeTypePicker
                open={nodePickerOpen}
                onClose={() => {
                    setNodePickerOpen(false)
                    setInsertAfterStepId(null)
                }}
                onSelect={addStepFromPicker}
            />

            <Modal>
                <Modal.Backdrop
                    isOpen={unsavedWarningOpen}
                    onOpenChange={setUnsavedWarningOpen}
                    variant="blur"
                    isDismissable={false}
                >
                    <Modal.Container size="sm">
                        <Modal.Dialog aria-label="Unsaved automation changes">
                            <Modal.Header>
                                <div>
                                    <Modal.Heading>Unsaved changes</Modal.Heading>
                                    <p className="mt-1 text-sm text-muted">
                                        You have changes that have not been saved. Save them before going back, or discard them and return to Automations.
                                    </p>
                                </div>
                            </Modal.Header>
                            <Modal.Footer>
                                <Button
                                    variant="secondary"
                                    onPress={() => setUnsavedWarningOpen(false)}
                                >
                                    Cancel
                                </Button>
                                <Button variant="danger" onPress={goBackToAutomations}>
                                    Discard
                                </Button>
                                <Button
                                    variant="primary"
                                    isDisabled={!canSave || savingDraft || steps.length === 0}
                                    isPending={savingDraft}
                                    onPress={() => void saveThenGoBack()}
                                >
                                    Save
                                </Button>
                            </Modal.Footer>
                        </Modal.Dialog>
                    </Modal.Container>
                </Modal.Backdrop>
            </Modal>
        </div>
    )
}
