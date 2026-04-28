import { useEffect, useMemo, useState } from 'react'
import { Button, Card, Input, Label, TextField } from '@heroui/react'
import { useNavigate } from '@tanstack/react-router'
import { apiClient } from '#/lib/api/core/client'
import { ApiError, getApiErrorMessage } from '#/lib/api/core/errors'
import { env } from '#/config/env'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import { Breadcrumbs } from '#/components/breadcrumbs'
import type {
    Collection,
    Field,
    WorkflowTrigger,
} from '#/lib/api/types/contracts'
import {
    CREATABLE_TRIGGER_TYPES,
    TRIGGER_TYPE_LABELS,
    buildWebhookUrl,
    initialTriggerFormState,
    serializeTriggerForm,
    serializeTriggerUpdateForm,
    triggerToFormState,
    type CreatableTriggerType,
    type TriggerFormState,
} from '../lib/trigger-form'
import { useWorkflow } from '../model/use-workflow'
import { RuleBuilder } from './rule-builder'

interface TriggerFormProps {
    workflowId: string
    /** When provided, the form operates in edit mode. */
    triggerId?: string
    /** Pre-populated existing trigger data for edit mode. */
    existingTrigger?: WorkflowTrigger
}

export function TriggerForm({
    workflowId,
    triggerId,
    existingTrigger,
}: TriggerFormProps) {
    const isEdit = !!triggerId && !!existingTrigger
    const navigate = useNavigate()
    const { workflow } = useWorkflow(workflowId)
    const [state, setState] = useState<TriggerFormState>(
        isEdit
            ? triggerToFormState(existingTrigger)
            : initialTriggerFormState('cron'),
    )
    const [submitting, setSubmitting] = useState(false)
    const [formError, setFormError] = useState<string | null>(null)

    const [collections, setCollections] = useState<Collection[]>([])
    const [collectionsLoading, setCollectionsLoading] = useState(false)
    const [collectionsError, setCollectionsError] = useState<string | null>(null)

    const [fields, setFields] = useState<Field[]>([])
    const [fieldsLoading, setFieldsLoading] = useState(false)

    const needsCollections =
        state.triggerType === 'record_created' ||
        state.triggerType === 'record_updated'

    useEffect(() => {
        if (!needsCollections) return
        let cancelled = false
        setCollectionsLoading(true)
        setCollectionsError(null)
        apiClient
            .listCollections()
            .then((result) => {
                if (cancelled) return
                setCollections(result.collections)
            })
            .catch(() => {
                if (cancelled) return
                setCollectionsError('Unable to load tables.')
            })
            .finally(() => {
                if (!cancelled) setCollectionsLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [needsCollections])

    useEffect(() => {
        if (!needsCollections || !state.collectionId) {
            setFields([])
            return
        }
        let cancelled = false
        setFieldsLoading(true)
        apiClient
            .listFields(state.collectionId)
            .then((result) => {
                if (cancelled) return
                setFields(result.fields)
            })
            .catch(() => {
                if (!cancelled) setFields([])
            })
            .finally(() => {
                if (!cancelled) setFieldsLoading(false)
            })
        return () => {
            cancelled = true
        }
    }, [needsCollections, state.collectionId])

    const webhookPreview = useMemo(
        () => buildWebhookUrl(env.apiBaseUrl, state.webhookPath.trim() || null),
        [state.webhookPath],
    )

    const handleTypeChange = (next: CreatableTriggerType) => {
        if (isEdit) return // type is locked in edit mode
        setState({ ...initialTriggerFormState(next) })
        setFormError(null)
    }

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault()
        setSubmitting(true)
        setFormError(null)
        try {
            if (isEdit) {
                const result = serializeTriggerUpdateForm(state)
                if (!result.ok) {
                    setFormError(result.error)
                    setSubmitting(false)
                    return
                }
                await apiClient.updateWorkflowTrigger(triggerId, result.payload)
            } else {
                const result = serializeTriggerForm(workflowId, state)
                if (!result.ok) {
                    setFormError(result.error)
                    setSubmitting(false)
                    return
                }
                await apiClient.createWorkflowTrigger(result.payload)
            }
            void navigate({
                to: '/automations/$automationId',
                params: { automationId: workflowId },
            })
        } catch (err) {
            if (err instanceof ApiError && err.code === 'DUPLICATE_WEBHOOK_PATH') {
                setFormError(
                    'That webhook path is already in use. Please pick another.',
                )
            } else if (
                err instanceof ApiError &&
                err.code === 'COLLECTION_NOT_FOUND'
            ) {
                setFormError('The selected table no longer exists.')
            } else {
                setFormError(
                    getApiErrorMessage(err) ??
                    (isEdit
                        ? 'Unable to update trigger right now.'
                        : 'Unable to create trigger right now.'),
                )
            }
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
            <Breadcrumbs
                items={[
                    { label: 'Automations', to: '/automations' },
                    {
                        label: workflow?.name ?? 'Automation',
                        to: '/automations/$automationId',
                        params: { automationId: workflowId },
                    },
                    { label: isEdit ? 'Edit trigger' : 'New trigger' },
                ]}
            />
            <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                <Card.Header className="flex flex-col items-start gap-2 p-0">
                    <Card.Title className="font-display text-3xl font-extrabold text-black">
                        {isEdit ? 'Edit trigger' : 'New trigger'}
                    </Card.Title>
                    <Card.Description className="text-sm text-muted">
                        {isEdit
                            ? 'Update the trigger configuration. Trigger type, webhook path, and table cannot be changed after creation.'
                            : 'Triggers tell the automation engine when to start a run — on a schedule, when an external system calls in, or when a record changes.'}
                    </Card.Description>
                </Card.Header>
                <Card.Content className="mt-5 p-0">
                    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
                        <div className="flex flex-col gap-1.5">
                            <label
                                htmlFor="trigger-type"
                                className="text-sm font-semibold text-foreground"
                            >
                                Trigger type
                            </label>
                            {isEdit ? (
                                <p className="flex h-11 items-center rounded-lg border border-border/60 bg-muted/10 px-3 text-sm text-muted">
                                    {TRIGGER_TYPE_LABELS[state.triggerType] ?? state.triggerType}
                                </p>
                            ) : (
                                <select
                                    id="trigger-type"
                                    className="h-11 rounded-lg border border-border/90 bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                                    value={state.triggerType}
                                    onChange={(e) =>
                                        handleTypeChange(e.target.value as CreatableTriggerType)
                                    }
                                >
                                    {CREATABLE_TRIGGER_TYPES.map((type) => (
                                        <option key={type} value={type}>
                                            {TRIGGER_TYPE_LABELS[type]}
                                        </option>
                                    ))}
                                </select>
                            )}
                        </div>

                        <label className="flex items-center gap-2 text-sm text-foreground">
                            <input
                                type="checkbox"
                                checked={state.isEnabled}
                                onChange={(e) =>
                                    setState({ ...state, isEnabled: e.target.checked })
                                }
                                className="h-4 w-4 rounded border-border/90 bg-background"
                            />
                            Enabled (uncheck to create the trigger in a paused state)
                        </label>

                        {state.triggerType === 'cron' ? (
                            <CronFields state={state} setState={setState} />
                        ) : null}

                        {state.triggerType === 'webhook' ? (
                            <WebhookFields
                                state={state}
                                setState={setState}
                                previewUrl={webhookPreview}
                                isEdit={isEdit}
                            />
                        ) : null}

                        {needsCollections ? (
                            <RecordFields
                                state={state}
                                setState={setState}
                                collections={collections}
                                collectionsLoading={collectionsLoading}
                                collectionsError={collectionsError}
                                fields={fields}
                                fieldsLoading={fieldsLoading}
                            />
                        ) : null}

                        {formError ? (
                            <ThemedAlert
                                status="danger"
                                title="Cannot create trigger"
                                description={formError}
                            />
                        ) : null}

                        <div className="flex justify-end gap-3 pt-1">
                            <Button
                                type="button"
                                variant="outline"
                                onPress={() =>
                                    void navigate({
                                        to: '/automations/$automationId',
                                        params: { automationId: workflowId },
                                    })
                                }
                            >
                                Cancel
                            </Button>
                            <Button type="submit" variant="primary" isDisabled={submitting}>
                                {submitting
                                    ? isEdit
                                        ? 'Saving...'
                                        : 'Creating...'
                                    : isEdit
                                        ? 'Save changes'
                                        : 'Create trigger'}
                            </Button>
                        </div>
                    </form>
                </Card.Content>
            </Card>
        </div>
    )
}

function CronFields({
    state,
    setState,
}: {
    state: TriggerFormState
    setState: (s: TriggerFormState) => void
}) {
    return (
        <TextField variant="secondary" isRequired>
            <Label className="text-sm font-semibold text-foreground">
                Schedule expression
            </Label>
            <Input
                className="h-11 border-border/90 bg-background font-mono"
                placeholder="rate(5 minutes)"
                value={state.scheduleExpression}
                onChange={(e) =>
                    setState({ ...state, scheduleExpression: e.target.value })
                }
            />
            <p className="mt-1 text-xs text-muted">
                Accepts AWS EventBridge expressions: <code>rate(5 minutes)</code>,{' '}
                <code>cron(0 9 * * ? *)</code>, or <code>at(2026-01-01T00:00:00)</code>.
            </p>
        </TextField>
    )
}

function WebhookFields({
    state,
    setState,
    previewUrl,
    isEdit = false,
}: {
    state: TriggerFormState
    setState: (s: TriggerFormState) => void
    previewUrl: string | null
    isEdit?: boolean
}) {
    const [copied, setCopied] = useState(false)
    const copy = async () => {
        if (!previewUrl) return
        try {
            await navigator.clipboard.writeText(previewUrl)
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
        } catch {
            // clipboard may be unavailable — fall back silently
        }
    }

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
                <label className="text-sm font-semibold text-foreground">
                    Webhook path
                </label>
                {isEdit ? (
                    <p className="flex h-11 items-center rounded-lg border border-border/60 bg-muted/10 px-3 font-mono text-sm text-muted">
                        {state.webhookPath}
                    </p>
                ) : (
                    <TextField variant="secondary" isRequired>
                        <Label className="text-sm font-semibold text-foreground">
                            Webhook path
                        </Label>
                        <Input
                            className="h-11 border-border/90 bg-background font-mono"
                            placeholder="stripe-events"
                            value={state.webhookPath}
                            onChange={(e) =>
                                setState({
                                    ...state,
                                    webhookPath: e.target.value.toLowerCase(),
                                })
                            }
                        />
                        <p className="mt-1 text-xs text-muted">
                            Lowercase letters, digits, <code>_</code> and <code>-</code> only.
                            3–100 characters.
                        </p>
                    </TextField>
                )}
            </div>

            {previewUrl ? (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border/80 bg-background p-3 text-sm">
                    <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Public URL
                    </span>
                    <code className="break-all font-mono text-xs">{previewUrl}</code>
                    <Button type="button" variant="outline" onPress={() => void copy()}>
                        {copied ? 'Copied' : 'Copy'}
                    </Button>
                </div>
            ) : null}

            <TextField variant="secondary">
                <Label className="text-sm font-semibold text-foreground">
                    HMAC signing secret (optional)
                </Label>
                <Input
                    className="h-11 border-border/90 bg-background font-mono"
                    placeholder="STRIPE_WEBHOOK_SECRET"
                    value={state.secretKeyRef}
                    onChange={(e) => setState({ ...state, secretKeyRef: e.target.value })}
                />
                <p className="mt-1 text-xs text-muted">
                    Name of an existing tenant secret. When set, incoming requests must
                    carry a matching HMAC signature.
                </p>
            </TextField>
        </div>
    )
}

function RecordFields({
    state,
    setState,
    collections,
    collectionsLoading,
    collectionsError,
    fields,
    fieldsLoading,
}: {
    state: TriggerFormState
    setState: (s: TriggerFormState) => void
    collections: Collection[]
    collectionsLoading: boolean
    collectionsError: string | null
    fields: Field[]
    fieldsLoading: boolean
}) {
    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
                <label
                    htmlFor="trigger-collection"
                    className="text-sm font-semibold text-foreground"
                >
                    Table
                </label>
                <select
                    id="trigger-collection"
                    className="h-11 rounded-lg border border-border/90 bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                    value={state.collectionId}
                    onChange={(e) => setState({ ...state, collectionId: e.target.value })}
                    disabled={collectionsLoading}
                >
                    <option value="">
                        {collectionsLoading ? 'Loading tables...' : 'Select a table...'}
                    </option>
                    {collections.map((collection) => (
                        <option key={collection.id} value={collection.id}>
                            {collection.name}
                        </option>
                    ))}
                </select>
                {collectionsError ? (
                    <p className="text-xs text-danger">{collectionsError}</p>
                ) : null}
            </div>

            <div>
                <p className="text-sm font-semibold text-foreground">
                    Filter rules (optional)
                </p>
                <p className="text-xs text-muted">
                    Only run the automation when the record matches these rules.
                    {fieldsLoading ? ' Loading fields…' : null}
                </p>
            </div>
            <RuleBuilder
                match={state.filterMatch}
                rules={state.filterRules}
                availableFields={fields}
                isDisabled={!state.collectionId}
                onChange={(next) =>
                    setState({
                        ...state,
                        filterMatch: next.match,
                        filterRules: next.rules,
                    })
                }
            />
        </div>
    )
}
