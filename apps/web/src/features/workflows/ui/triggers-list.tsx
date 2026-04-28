import { useMemo, useState } from 'react'
import { Button, Card, Modal } from '@heroui/react'
import { useNavigate } from '@tanstack/react-router'
import { apiClient } from '#/lib/api/core/client'
import { ApiError, getApiErrorMessage } from '#/lib/api/core/errors'
import { env } from '#/config/env'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import { RequirePermission } from '#/features/auth/ui/require-permission'
import { usePermissions } from '#/features/auth/model/use-permissions'
import type { WorkflowTrigger } from '#/lib/api/types/contracts'
import { buildWebhookUrl, describeTrigger } from '../lib/trigger-form'
import { useWorkflowTriggers } from '../model/use-workflow-triggers'

function kindTone(kind: string) {
    switch (kind) {
        case 'cron':
        case 'scheduled':
            return 'bg-primary/10 text-primary border-primary/25'
        case 'webhook':
            return 'bg-warning/10 text-warning border-warning/25'
        case 'record_created':
        case 'record_updated':
            return 'bg-success/10 text-success border-success/25'
        default:
            return 'bg-muted/15 text-muted border-border'
    }
}

export function TriggersList({ workflowId }: { workflowId: string }) {
    const navigate = useNavigate()
    const { triggers, loading, error, refetch } = useWorkflowTriggers(workflowId)
    const { has } = usePermissions()
    const canCreate = has('workflow_triggers:create')
    const canUpdate = has('workflow_triggers:update')
    const canDelete = has('workflow_triggers:delete')
    const canTrigger = has('workflows:trigger')

    const [actionError, setActionError] = useState<string | null>(null)
    const [pendingId, setPendingId] = useState<string | null>(null)
    const [testingId, setTestingId] = useState<string | null>(null)
    const [copiedId, setCopiedId] = useState<string | null>(null)
    const [deleteTarget, setDeleteTarget] = useState<WorkflowTrigger | null>(null)

    const sorted = useMemo(
        () => [...triggers].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        [triggers],
    )

    const toggleEnabled = async (trigger: WorkflowTrigger) => {
        setActionError(null)
        setPendingId(trigger.id)
        try {
            await apiClient.updateWorkflowTrigger(trigger.id, {
                isEnabled: !trigger.isEnabled,
            })
            await refetch()
        } catch (err) {
            setActionError(
                getApiErrorMessage(err) ?? 'Unable to update the trigger right now.',
            )
        } finally {
            setPendingId(null)
        }
    }

    const testTrigger = async (trigger: WorkflowTrigger) => {
        setActionError(null)
        setTestingId(trigger.id)
        try {
            const { runId } = await apiClient.triggerWorkflow(workflowId, {})
            await navigate({
                to: '/activity/$runId',
                params: { runId },
                search: { automationId: workflowId },
            })
        } catch (err) {
            setActionError(
                getApiErrorMessage(err) ?? 'Unable to start a test run right now.',
            )
        } finally {
            setTestingId(null)
        }
    }

    const copyWebhookUrl = async (trigger: WorkflowTrigger) => {
        const url = buildWebhookUrl(env.apiBaseUrl, trigger.webhookPath)
        if (!url) return
        try {
            await navigator.clipboard.writeText(url)
            setCopiedId(trigger.id)
            setTimeout(() => setCopiedId(null), 1500)
        } catch {
            // clipboard unavailable — fall back silently
        }
    }

    const deleteTrigger = async (trigger: WorkflowTrigger) => {
        setDeleteTarget(trigger)
    }

    const confirmDeleteTrigger = async () => {
        if (!deleteTarget) return
        setActionError(null)
        setPendingId(deleteTarget.id)
        try {
            await apiClient.deleteWorkflowTrigger(deleteTarget.id)
            await refetch()
            setDeleteTarget(null)
        } catch (err) {
            if (err instanceof ApiError && err.code === 'SCHEDULER_FAILED') {
                setActionError(
                    'The scheduler rejected the delete. The trigger may still exist upstream.',
                )
            } else {
                setActionError(
                    getApiErrorMessage(err) ?? 'Unable to delete the trigger right now.',
                )
            }
        } finally {
            setPendingId(null)
        }
    }

    return (
        <Card className="border border-border/80 bg-surface p-5 sm:p-6">
            <Card.Header className="flex flex-col gap-2 p-0 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <Card.Title className="text-xl font-bold text-foreground">
                        Triggers
                    </Card.Title>
                    <Card.Description className="text-sm text-muted">
                        Schedules, webhooks, and record-change listeners that start this
                        automation.
                    </Card.Description>
                </div>
                <RequirePermission perm="workflow_triggers:create">
                    <Button
                        variant="primary"
                        onPress={() =>
                            void navigate({
                                to: '/automations/$automationId/triggers/new',
                                params: { automationId: workflowId },
                            })
                        }
                        isDisabled={!canCreate}
                    >
                        New trigger
                    </Button>
                </RequirePermission>
            </Card.Header>
            <Card.Content className="mt-4 space-y-4 p-0">
                {actionError ? (
                    <ThemedAlert
                        status="danger"
                        title="Action failed"
                        description={actionError}
                    />
                ) : null}
                {error ? (
                    <ThemedAlert
                        status="danger"
                        title="Load failed"
                        description={error}
                    />
                ) : null}

                {loading ? (
                    <p className="text-sm uppercase tracking-[0.14em] text-muted">
                        Loading triggers...
                    </p>
                ) : sorted.length === 0 ? (
                    <p className="text-sm text-muted">
                        No triggers yet. Add one to run this automation on a schedule,
                        webhook, or record change.
                    </p>
                ) : (
                    <ul className="space-y-3">
                        {sorted.map((trigger) => {
                            const busy = pendingId === trigger.id
                            const testing = testingId === trigger.id
                            const webhookUrl =
                                trigger.triggerType === 'webhook'
                                    ? buildWebhookUrl(env.apiBaseUrl, trigger.webhookPath)
                                    : null
                            const copied = copiedId === trigger.id
                            const isTestable =
                                trigger.triggerType === 'manual' ||
                                trigger.triggerType === 'cron' ||
                                trigger.triggerType === 'webhook'
                            return (
                                <li
                                    key={trigger.id}
                                    className="rounded-xl border border-border/80 bg-background p-4"
                                >
                                    <div className="flex flex-wrap items-start justify-between gap-3">
                                        <div className="flex flex-col gap-2">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span
                                                    className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] ${kindTone(trigger.triggerType)}`}
                                                >
                                                    {trigger.triggerType.replace('_', ' ')}
                                                </span>
                                                <span
                                                    className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] ${trigger.isEnabled
                                                        ? 'bg-success/10 text-success border-success/25'
                                                        : 'bg-muted/15 text-muted border-border'
                                                        }`}
                                                >
                                                    {trigger.isEnabled ? 'enabled' : 'paused'}
                                                </span>
                                                {trigger.eventbridgeScheduleName ? (
                                                    <span className="inline-flex rounded-full border border-border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                                                        scheduled
                                                    </span>
                                                ) : null}
                                            </div>
                                            <p className="break-all font-mono text-sm text-foreground">
                                                {describeTrigger(trigger)}
                                            </p>
                                            {webhookUrl ? (
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <code className="break-all font-mono text-xs text-muted">
                                                        {webhookUrl}
                                                    </code>
                                                    <button
                                                        type="button"
                                                        onClick={() => void copyWebhookUrl(trigger)}
                                                        className="rounded border border-border/60 px-2 py-0.5 text-[11px] text-muted hover:bg-muted/10"
                                                    >
                                                        {copied ? 'Copied' : 'Copy URL'}
                                                    </button>
                                                </div>
                                            ) : null}
                                            <p className="text-xs text-muted">
                                                Updated {new Date(trigger.updatedAt).toLocaleString()}
                                            </p>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            {canUpdate ? (
                                                <Button
                                                    variant="outline"
                                                    isDisabled={busy || testing}
                                                    onPress={() =>
                                                        void navigate({
                                                            to: '/automations/$automationId/triggers/$triggerId/edit',
                                                            params: {
                                                                automationId: workflowId,
                                                                triggerId: trigger.id,
                                                            },
                                                        })
                                                    }
                                                >
                                                    Edit
                                                </Button>
                                            ) : null}
                                            {canUpdate ? (
                                                <Button
                                                    variant="outline"
                                                    isDisabled={busy || testing}
                                                    onPress={() => void toggleEnabled(trigger)}
                                                >
                                                    {busy
                                                        ? 'Saving...'
                                                        : trigger.isEnabled
                                                            ? 'Pause'
                                                            : 'Resume'}
                                                </Button>
                                            ) : null}
                                            {canTrigger && isTestable ? (
                                                <Button
                                                    variant="outline"
                                                    isDisabled={busy || testing}
                                                    onPress={() => void testTrigger(trigger)}
                                                >
                                                    {testing ? 'Starting...' : 'Test'}
                                                </Button>
                                            ) : null}
                                            {canDelete ? (
                                                <Button
                                                    variant="danger"
                                                    isDisabled={busy || testing}
                                                    onPress={() => void deleteTrigger(trigger)}
                                                >
                                                    Delete
                                                </Button>
                                            ) : null}
                                        </div>
                                    </div>
                                </li>
                            )
                        })}
                    </ul>
                )}
            </Card.Content>

            <Modal>
                <Modal.Backdrop
                    isOpen={deleteTarget !== null}
                    onOpenChange={(isOpen) => {
                        if (!isOpen) setDeleteTarget(null)
                    }}
                    variant="blur"
                >
                    <Modal.Container size="md" scroll="inside">
                        <Modal.Dialog aria-label="Delete trigger confirmation">
                            <Modal.CloseTrigger />
                            <Modal.Header>
                                <Modal.Heading>Delete trigger?</Modal.Heading>
                            </Modal.Header>
                            <Modal.Body className="relative overflow-visible">
                                <p className="text-sm text-muted">
                                    This cannot be undone.
                                </p>
                            </Modal.Body>
                            <Modal.Footer>
                                <Button variant="secondary" slot="close">
                                    Cancel
                                </Button>
                                <Button variant="danger" onPress={() => void confirmDeleteTrigger()}>
                                    Delete
                                </Button>
                            </Modal.Footer>
                        </Modal.Dialog>
                    </Modal.Container>
                </Modal.Backdrop>
            </Modal>
        </Card>
    )
}
