import { Button, Input, Label, TextField } from '@heroui/react'
import type { Collection, TenantSecret } from '#/lib/api/types/contracts'
import {
    issuesForStep,
    type StepDraft,
    type StepIssue,
} from '#/features/workflows/lib/dag-draft'
import { StepFormAiAgent } from '#/features/workflows/ui/version-builder/step-form-ai-agent'
import { StepFormApiCall } from '#/features/workflows/ui/version-builder/step-form-api-call'
import { StepFormCondition } from '#/features/workflows/ui/version-builder/step-form-condition'
import { StepFormCreateRecord } from '#/features/workflows/ui/version-builder/step-form-create-record'
import { StepFormDelay } from '#/features/workflows/ui/version-builder/step-form-delay'
import { StepFormFetchData } from '#/features/workflows/ui/version-builder/step-form-fetch-data'
import { StepFormLogEvent } from '#/features/workflows/ui/version-builder/step-form-log-event'
import { StepFormLoopRecords } from '#/features/workflows/ui/version-builder/step-form-loop-records'
import { StepFormSendMessage } from '#/features/workflows/ui/version-builder/step-form-send-message'
import { StepFormUpdateRecord } from '#/features/workflows/ui/version-builder/step-form-update-record'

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
                <StepFormCondition
                    {...props}
                    allSteps={allSteps}
                    stepId={step.id}
                />
            )
        case 'delay':
            return <StepFormDelay {...props} />
        default:
            return (
                <p className="text-sm text-muted">
                    This step type has no dedicated form yet.
                </p>
            )
    }
}

export function BuilderRightPanel({
    step,
    allSteps,
    stepIssues,
    collections,
    secrets,
    onChange,
    onDelete,
}: {
    step: StepDraft | null
    allSteps: StepDraft[]
    stepIssues: StepIssue[]
    collections: Collection[]
    secrets: TenantSecret[]
    onChange: (patch: Partial<StepDraft>) => void
    onDelete: () => void
}) {
    if (!step) {
        return (
            <aside className="h-full min-h-0 border-l border-border/80 bg-surface p-4">
                <p className="text-sm text-muted">Select a node to edit step details.</p>
            </aside>
        )
    }

    const issues = issuesForStep(stepIssues, step.id)

    return (
        <aside className="h-full min-h-0 overflow-auto border-l border-border/80 bg-surface p-4">
            <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-muted">Step details</h2>

            <div className="mt-4 space-y-3">
                <TextField isInvalid={issues.has('id')}>
                    <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Step id
                    </Label>
                    <Input
                        className="border-border/90 bg-background font-mono"
                        value={step.id}
                        onChange={(event) => onChange({ id: event.target.value })}
                    />
                    {issues.has('id') ? (
                        <p className="mt-1 text-xs text-danger">{issues.get('id')}</p>
                    ) : null}
                </TextField>

                <TextField isInvalid={issues.has('name')}>
                    <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Name
                    </Label>
                    <Input
                        className="border-border/90 bg-background"
                        value={step.name}
                        onChange={(event) => onChange({ name: event.target.value })}
                    />
                    {issues.has('name') ? (
                        <p className="mt-1 text-xs text-danger">{issues.get('name')}</p>
                    ) : null}
                </TextField>

                <div>
                    <label className="text-xs font-semibold uppercase tracking-wide text-muted">Description</label>
                    <textarea
                        className="mt-1 min-h-[70px] w-full rounded-lg border border-border/90 bg-background px-3 py-2 text-sm text-foreground"
                        value={step.description}
                        onChange={(event) => onChange({ description: event.target.value })}
                    />
                </div>

                <StepConfigForm
                    step={step}
                    allSteps={allSteps}
                    collections={collections}
                    secrets={secrets}
                    issues={issues}
                    onChange={(config) => onChange({ config })}
                />

                <div className="flex justify-end pt-2">
                    <Button variant="outline" onPress={onDelete}>
                        Remove step
                    </Button>
                </div>
            </div>
        </aside>
    )
}
