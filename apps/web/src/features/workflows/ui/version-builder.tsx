import { useEffect, useMemo, useState } from 'react'
import { Button, Card, Input, Label, TextField } from '@heroui/react'
import { useNavigate } from '@tanstack/react-router'
import { apiClient } from '#/lib/api/core/client'
import { getApiErrorMessage } from '#/lib/api/core/errors'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import { usePermissions } from '#/features/auth/model/use-permissions'
import { Forbidden } from '#/features/auth/ui/forbidden'
import type { Collection, TenantSecret } from '#/lib/api/types/contracts'
import {
    ADDABLE_STEP_TYPES,
    STEP_TYPE_LABELS,
    dagToStepDrafts,
    emptyDagDraft,
    emptyStepDraft,
    issuesForStep,
    serializeDraft,
    validateAndSerialize,
    type DagDraft,
    type StepDraft,
    type StepIssue,
} from '../lib/dag-draft'
import { DependsOnPicker } from './version-builder/depends-on-picker'
import { StepFormAiAgent } from './version-builder/step-form-ai-agent'
import { StepFormSendMessage } from './version-builder/step-form-send-message'
import { StepFormFetchData } from './version-builder/step-form-fetch-data'
import { StepFormApiCall } from './version-builder/step-form-api-call'
import { StepFormLoopRecords } from './version-builder/step-form-loop-records'
import { StepFormCreateRecord } from './version-builder/step-form-create-record'
import { StepFormUpdateRecord } from './version-builder/step-form-update-record'
import { StepFormLogEvent } from './version-builder/step-form-log-event'
import { StepFormCondition } from './version-builder/step-form-condition'
import { StepFormDelay } from './version-builder/step-form-delay'

// ---------------------------------------------------------------------------
// Step type badge colours
// ---------------------------------------------------------------------------

const STEP_TYPE_COLOURS: Record<string, string> = {
    trigger: 'bg-secondary/20 text-secondary',
    delay: 'bg-muted/20 text-muted',
    condition: 'bg-warning/20 text-warning',
    ai_agent: 'bg-primary/20 text-primary',
    send_message: 'bg-success/20 text-success',
    fetch_data: 'bg-info/20 text-info',
    api_call: 'bg-info/20 text-info',
    loop_records: 'bg-warning/20 text-warning',
    create_record: 'bg-success/20 text-success',
    update_record: 'bg-success/20 text-success',
    log_event: 'bg-muted/20 text-muted',
}

function stepBadge(type: string): string {
    return STEP_TYPE_COLOURS[type] ?? 'bg-muted/10 text-muted'
}

// ---------------------------------------------------------------------------
// Step config form dispatcher
// ---------------------------------------------------------------------------

function StepConfigForm({
    step,
    allSteps,
    collections,
    secrets,
    issues,
    onChange,
    disabled,
}: {
    step: StepDraft
    allSteps: StepDraft[]
    collections: Collection[]
    secrets: TenantSecret[]
    issues: Map<string, string>
    onChange: (config: Record<string, unknown>) => void
    disabled?: boolean
}) {
    const props = { config: step.config, onChange, issues, disabled }

    switch (step.type) {
        case 'ai_agent':
            return <StepFormAiAgent {...props} />
        case 'send_message':
            return <StepFormSendMessage {...props} />
        case 'fetch_data':
            return <StepFormFetchData {...props} collections={collections} />
        case 'api_call':
            return <StepFormApiCall {...props} secrets={secrets} />
        case 'loop_records':
            return <StepFormLoopRecords {...props} collections={collections} />
        case 'create_record':
            return <StepFormCreateRecord {...props} collections={collections} />
        case 'update_record':
            return <StepFormUpdateRecord {...props} collections={collections} />
        case 'log_event':
            return <StepFormLogEvent {...props} />
        case 'condition':
            return (
                <StepFormCondition {...props} allSteps={allSteps} stepId={step.id} />
            )
        case 'delay':
            return <StepFormDelay {...props} />
        case 'trigger':
            return (
                <p className="text-sm text-muted">
                    The trigger step is the entry point. Its config is managed through the
                    Triggers tab.
                </p>
            )
        default:
            return (
                <p className="text-sm text-muted">
                    No form available for step type{' '}
                    <code className="text-foreground">{step.type}</code>.
                </p>
            )
    }
}

// ---------------------------------------------------------------------------
// Single step card
// ---------------------------------------------------------------------------

function StepCard({
    step,
    index,
    total,
    allSteps,
    collections,
    secrets,
    stepIssues,
    onChange,
    onRemove,
    onMoveUp,
    onMoveDown,
    disabled,
}: {
    step: StepDraft
    index: number
    total: number
    allSteps: StepDraft[]
    collections: Collection[]
    secrets: TenantSecret[]
    stepIssues: StepIssue[]
    onChange: (patch: Partial<StepDraft>) => void
    onRemove: () => void
    onMoveUp: () => void
    onMoveDown: () => void
    disabled?: boolean
}) {
    const [open, setOpen] = useState(true)
    const issues = useMemo(
        () => issuesForStep(stepIssues, step.id),
        [stepIssues, step.id],
    )
    const hasErrors = issues.size > 0

    return (
        <Card
            className={`border bg-surface ${hasErrors ? 'border-danger/60' : 'border-border/80'
                }`}
        >
            {/* Header */}
            <button
                type="button"
                className="flex w-full items-center gap-3 p-4 text-left"
                onClick={() => setOpen((o) => !o)}
            >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted/20 text-xs font-bold text-muted">
                    {index + 1}
                </span>
                <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${stepBadge(step.type)}`}
                >
                    {STEP_TYPE_LABELS[step.type] ?? step.type}
                </span>
                <span className="flex-1 truncate font-medium text-foreground">
                    {step.name || <span className="text-muted italic">Unnamed step</span>}
                </span>
                <code className="hidden shrink-0 text-xs text-muted/70 sm:block">
                    {step.id}
                </code>
                {hasErrors && (
                    <span className="shrink-0 text-xs font-semibold text-danger">
                        {issues.size} error{issues.size > 1 ? 's' : ''}
                    </span>
                )}
                <span className="ml-1 text-muted">{open ? '▲' : '▼'}</span>
            </button>

            {open && (
                <div className="border-t border-border/60 px-4 pb-5 pt-4">
                    {/* Common step fields */}
                    <div className="mb-4 grid gap-3 sm:grid-cols-2">
                        <TextField isDisabled={disabled} isInvalid={issues.has('id')}>
                            <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                Step ID <span className="text-danger">*</span>
                            </Label>
                            <Input
                                className="border-border/90 bg-background font-mono"
                                value={step.id}
                                onChange={(e) => onChange({ id: e.target.value })}
                            />
                            <p className="mt-0.5 text-xs text-muted">
                                Alphanumeric, dashes, underscores. Referenced by dependsOn.
                            </p>
                            {issues.has('id') && (
                                <p className="mt-0.5 text-xs text-danger">{issues.get('id')}</p>
                            )}
                        </TextField>

                        <TextField isDisabled={disabled} isInvalid={issues.has('name')}>
                            <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                Name <span className="text-danger">*</span>
                            </Label>
                            <Input
                                className="border-border/90 bg-background"
                                value={step.name}
                                onChange={(e) => onChange({ name: e.target.value })}
                            />
                            {issues.has('name') && (
                                <p className="mt-0.5 text-xs text-danger">
                                    {issues.get('name')}
                                </p>
                            )}
                        </TextField>

                        <div className="sm:col-span-2">
                            <TextField isDisabled={disabled}>
                                <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                    Description
                                </Label>
                                <Input
                                    className="border-border/90 bg-background"
                                    value={step.description}
                                    onChange={(e) => onChange({ description: e.target.value })}
                                />
                            </TextField>
                        </div>
                    </div>

                    {/* Depends on */}
                    {allSteps.some((s) => s.id !== step.id) && (
                        <div className="mb-4 flex flex-col gap-1.5">
                            <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                                Depends on
                            </span>
                            <DependsOnPicker
                                stepId={step.id}
                                allSteps={allSteps}
                                selected={step.dependsOn}
                                onChange={(next) => onChange({ dependsOn: next })}
                                disabled={disabled}
                            />
                            {issues.has('dependsOn') && (
                                <p className="text-xs text-danger">{issues.get('dependsOn')}</p>
                            )}
                        </div>
                    )}

                    {/* Config form */}
                    <div className="mb-4">
                        <StepConfigForm
                            step={step}
                            allSteps={allSteps}
                            collections={collections}
                            secrets={secrets}
                            issues={issues}
                            onChange={(config) => onChange({ config })}
                            disabled={disabled}
                        />
                    </div>

                    {/* Step-level actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/40 pt-3">
                        <div className="flex gap-2">
                            <button
                                type="button"
                                disabled={disabled || index === 0}
                                onClick={onMoveUp}
                                className="rounded border border-border/80 px-2 py-1 text-xs text-muted hover:text-foreground disabled:opacity-40"
                            >
                                ↑ Up
                            </button>
                            <button
                                type="button"
                                disabled={disabled || index === total - 1}
                                onClick={onMoveDown}
                                className="rounded border border-border/80 px-2 py-1 text-xs text-muted hover:text-foreground disabled:opacity-40"
                            >
                                ↓ Down
                            </button>
                        </div>
                        <button
                            type="button"
                            disabled={disabled}
                            onClick={onRemove}
                            className="rounded border border-danger/40 px-2 py-1 text-xs text-danger hover:bg-danger/10 disabled:opacity-40"
                        >
                            Remove step
                        </button>
                    </div>
                </div>
            )}
        </Card>
    )
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function VersionBuilder({ workflowId }: { workflowId: string }) {
    const navigate = useNavigate()
    const { has } = usePermissions()
    const canSave = has('workflows:create')

    const [draft, setDraft] = useState<DagDraft>(emptyDagDraft)
    const [addType, setAddType] = useState<string>(ADDABLE_STEP_TYPES[0])
    const [stepIssues, setStepIssues] = useState<StepIssue[]>([])
    const [globalError, setGlobalError] = useState<string | null>(null)
    const [submitError, setSubmitError] = useState<string | null>(null)
    const [submitting, setSubmitting] = useState(false)

    // JSON preview / import state
    const [jsonMode, setJsonMode] = useState<'form' | 'preview' | 'import'>(
        'form',
    )
    const [importText, setImportText] = useState('')
    const [importError, setImportError] = useState<string | null>(null)

    // Contextual data for pickers
    const [collections, setCollections] = useState<Collection[]>([])
    const [secrets, setSecrets] = useState<TenantSecret[]>([])

    useEffect(() => {
        let cancelled = false
        apiClient
            .listCollections()
            .then((r) => {
                if (!cancelled) setCollections(r.collections)
            })
            .catch(() => {
                /* best-effort */
            })
        apiClient
            .listSecrets()
            .then((r) => {
                if (!cancelled) setSecrets(r.secrets)
            })
            .catch(() => {
                /* best-effort */
            })
        return () => {
            cancelled = true
        }
    }, [])

    if (!canSave) {
        return (
            <Forbidden message="You need the workflows:create permission to author new versions." />
        )
    }

    // ---------------------------------------------------------------------------
    // Draft mutation helpers
    // ---------------------------------------------------------------------------

    const updateStep = (index: number, patch: Partial<StepDraft>) => {
        setDraft((prev) => ({
            steps: prev.steps.map((s, i) => (i === index ? { ...s, ...patch } : s)),
        }))
    }

    const removeStep = (index: number) => {
        setDraft((prev) => ({ steps: prev.steps.filter((_, i) => i !== index) }))
    }

    const moveStep = (index: number, direction: 'up' | 'down') => {
        setDraft((prev) => {
            const steps = [...prev.steps]
            const target = direction === 'up' ? index - 1 : index + 1
            if (target < 0 || target >= steps.length) return prev
                ;[steps[index], steps[target]] = [steps[target]!, steps[index]!]
            return { steps }
        })
    }

    const addStep = () => {
        setDraft((prev) => ({
            steps: [
                ...prev.steps,
                emptyStepDraft(
                    addType as StepDraft['type'],
                    prev.steps.map((s) => s.id),
                ),
            ],
        }))
    }

    // ---------------------------------------------------------------------------
    // Submit
    // ---------------------------------------------------------------------------

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        setStepIssues([])
        setGlobalError(null)
        setSubmitError(null)

        const result = validateAndSerialize(draft)
        if (!result.ok) {
            setStepIssues(result.stepIssues)
            setGlobalError(result.globalError ?? null)
            // Scroll to first error
            return
        }

        setSubmitting(true)
        try {
            await apiClient.createVersion(workflowId, result.dag)
            void navigate({
                to: '/automations/$automationId',
                params: { automationId: workflowId },
            })
        } catch (error) {
            setSubmitError(
                getApiErrorMessage(
                    error,
                    'Unable to save the new version. Please try again.',
                ),
            )
        } finally {
            setSubmitting(false)
        }
    }

    // ---------------------------------------------------------------------------
    // JSON import
    // ---------------------------------------------------------------------------

    const handleImport = () => {
        setImportError(null)
        let parsed: unknown
        try {
            parsed = JSON.parse(importText)
        } catch {
            setImportError('Invalid JSON — fix the syntax and try again.')
            return
        }
        const steps = dagToStepDrafts(parsed)
        if (!steps) {
            setImportError(
                'Could not parse steps from the JSON. Ensure the object has a `steps` array.',
            )
            return
        }
        setDraft({ steps })
        setImportText('')
        setJsonMode('form')
    }

    const previewJson = useMemo(
        () => JSON.stringify(serializeDraft(draft), null, 2),
        [draft],
    )

    // ---------------------------------------------------------------------------
    // Render
    // ---------------------------------------------------------------------------

    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            {/* Heading row */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="font-display text-3xl font-extrabold text-black">
                    New version
                </h1>
                <div className="flex gap-2">
                    {/* JSON mode toggle */}
                    <div className="inline-flex rounded-lg border border-border/90 bg-background p-0.5">
                        {(['form', 'preview', 'import'] as const).map((mode) => (
                            <button
                                key={mode}
                                type="button"
                                onClick={() => {
                                    setJsonMode(mode)
                                    setImportError(null)
                                }}
                                className={`rounded-md px-3 py-1 text-xs font-semibold transition ${jsonMode === mode
                                        ? 'bg-primary text-primary-foreground shadow-sm'
                                        : 'text-muted hover:text-foreground'
                                    }`}
                            >
                                {mode === 'form'
                                    ? 'Form'
                                    : mode === 'preview'
                                        ? 'Preview JSON'
                                        : 'Import JSON'}
                            </button>
                        ))}
                    </div>
                    <Button
                        variant="outline"
                        className="w-fit"
                        onPress={() =>
                            void navigate({
                                to: '/automations/$automationId',
                                params: { automationId: workflowId },
                            })
                        }
                    >
                        Cancel
                    </Button>
                </div>
            </div>

            {/* Server submit error */}
            {submitError && (
                <ThemedAlert
                    status="danger"
                    title="Save failed"
                    description={submitError}
                />
            )}

            {/* Global validation error */}
            {globalError && (
                <ThemedAlert
                    status="danger"
                    title="Validation error"
                    description={globalError}
                />
            )}

            {/* JSON Preview pane */}
            {jsonMode === 'preview' && (
                <Card className="border border-border/80 bg-surface p-5">
                    <Card.Header className="p-0 pb-3">
                        <Card.Title className="text-base font-semibold text-black">
                            DAG preview
                        </Card.Title>
                        <Card.Description className="text-sm text-muted">
                            Read-only view of the serialised DAG. Switch to Import to paste a
                            full DAG JSON.
                        </Card.Description>
                    </Card.Header>
                    <pre className="overflow-x-auto rounded-lg border border-border/80 bg-background p-4 font-mono text-xs text-foreground">
                        {previewJson}
                    </pre>
                </Card>
            )}

            {/* JSON Import pane */}
            {jsonMode === 'import' && (
                <Card className="border border-border/80 bg-surface p-5">
                    <Card.Header className="p-0 pb-3">
                        <Card.Title className="text-base font-semibold text-black">
                            Import DAG JSON
                        </Card.Title>
                        <Card.Description className="text-sm text-muted">
                            Paste a full DAG JSON object. This will replace the current draft.
                        </Card.Description>
                    </Card.Header>
                    <div className="flex flex-col gap-3">
                        <textarea
                            className={`min-h-[200px] w-full rounded-lg border bg-background px-3 py-2 font-mono text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 ${importError ? 'border-danger/60' : 'border-border/80'
                                }`}
                            placeholder={'{\n  "steps": []\n}'}
                            value={importText}
                            onChange={(e) => {
                                setImportText(e.target.value)
                                if (importError) setImportError(null)
                            }}
                            spellCheck={false}
                        />
                        {importError && (
                            <p className="text-xs text-danger">{importError}</p>
                        )}
                        <div className="flex justify-end gap-2">
                            <Button
                                variant="outline"
                                onPress={() => {
                                    setJsonMode('form')
                                    setImportError(null)
                                }}
                            >
                                Cancel
                            </Button>
                            <Button
                                variant="primary"
                                isDisabled={!importText.trim()}
                                onPress={handleImport}
                            >
                                Import
                            </Button>
                        </div>
                    </div>
                </Card>
            )}

            {/* Step form builder */}
            {jsonMode === 'form' && (
                <form
                    onSubmit={(e) => void handleSubmit(e)}
                    className="flex flex-col gap-4"
                >
                    {draft.steps.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-border/80 bg-surface/60 p-10 text-center">
                            <p className="text-sm font-medium text-muted">No steps yet.</p>
                            <p className="mt-1 text-xs text-muted/70">
                                Add your first step below or import a DAG JSON.
                            </p>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-3">
                            {draft.steps.map((step, index) => (
                                <StepCard
                                    key={step.id + index}
                                    step={step}
                                    index={index}
                                    total={draft.steps.length}
                                    allSteps={draft.steps}
                                    collections={collections}
                                    secrets={secrets}
                                    stepIssues={stepIssues}
                                    onChange={(patch) => updateStep(index, patch)}
                                    onRemove={() => removeStep(index)}
                                    onMoveUp={() => moveStep(index, 'up')}
                                    onMoveDown={() => moveStep(index, 'down')}
                                    disabled={submitting}
                                />
                            ))}
                        </div>
                    )}

                    {/* Add step row */}
                    <div className="flex items-center gap-3 rounded-xl border border-dashed border-border/60 bg-surface/60 p-3">
                        <select
                            disabled={submitting}
                            className="h-9 flex-1 rounded-lg border border-border/90 bg-surface px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                            value={addType}
                            onChange={(e) => setAddType(e.target.value)}
                        >
                            {ADDABLE_STEP_TYPES.map((type) => (
                                <option key={type} value={type}>
                                    {STEP_TYPE_LABELS[type]}
                                </option>
                            ))}
                        </select>
                        <Button
                            variant="secondary"
                            isDisabled={submitting}
                            onPress={addStep}
                        >
                            + Add step
                        </Button>
                    </div>

                    {/* Submit row */}
                    <div className="flex justify-end gap-3 pt-2">
                        <Button
                            type="submit"
                            variant="primary"
                            isDisabled={submitting || draft.steps.length === 0}
                        >
                            {submitting ? 'Saving…' : 'Save as draft'}
                        </Button>
                    </div>
                </form>
            )}
        </div>
    )
}
