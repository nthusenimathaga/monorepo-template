import { useMemo, useState } from 'react';
import { Button, Card } from '@heroui/react';
import { useNavigate } from '@tanstack/react-router';
import { apiClient } from '#/lib/api/core/client';
import { ApiError, getApiErrorMessage } from '#/lib/api/core/errors';
import { ThemedAlert } from '#/features/auth/ui/themed-alert';
import { RequirePermission } from '#/features/auth/ui/require-permission';
import { usePermissions } from '#/features/auth/model/use-permissions';
import type { WorkflowTrigger } from '#/lib/api/types/contracts';
import { describeTrigger } from '../lib/trigger-form';
import { useWorkflowTriggers } from '../model/use-workflow-triggers';

function kindTone(kind: string) {
    switch (kind) {
        case 'cron':
        case 'scheduled':
            return 'bg-primary/10 text-primary border-primary/25';
        case 'webhook':
            return 'bg-warning/10 text-warning border-warning/25';
        case 'record_created':
        case 'record_updated':
            return 'bg-success/10 text-success border-success/25';
        default:
            return 'bg-muted/15 text-muted border-border';
    }
}

export function TriggersList({ workflowId }: { workflowId: string }) {
    const navigate = useNavigate();
    const { triggers, loading, error, refetch } = useWorkflowTriggers(workflowId);
    const { has } = usePermissions();
    const canCreate = has('workflow_triggers:create');
    const canUpdate = has('workflow_triggers:update');
    const canDelete = has('workflow_triggers:delete');

    const [actionError, setActionError] = useState<string | null>(null);
    const [pendingId, setPendingId] = useState<string | null>(null);

    const sorted = useMemo(
        () => [...triggers].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        [triggers],
    );

    const toggleEnabled = async (trigger: WorkflowTrigger) => {
        setActionError(null);
        setPendingId(trigger.id);
        try {
            await apiClient.updateWorkflowTrigger(trigger.id, {
                isEnabled: !trigger.isEnabled,
            });
            await refetch();
        } catch (err) {
            setActionError(
                getApiErrorMessage(err) ?? 'Unable to update the trigger right now.',
            );
        } finally {
            setPendingId(null);
        }
    };

    const deleteTrigger = async (trigger: WorkflowTrigger) => {
        if (!window.confirm('Delete this trigger? This cannot be undone.')) return;
        setActionError(null);
        setPendingId(trigger.id);
        try {
            await apiClient.deleteWorkflowTrigger(trigger.id);
            await refetch();
        } catch (err) {
            if (err instanceof ApiError && err.code === 'SCHEDULER_FAILED') {
                setActionError(
                    'The scheduler rejected the delete. The trigger may still exist upstream.',
                );
            } else {
                setActionError(
                    getApiErrorMessage(err) ?? 'Unable to delete the trigger right now.',
                );
            }
        } finally {
            setPendingId(null);
        }
    };

    return (
        <Card className="border border-border/80 bg-surface p-5 sm:p-6">
            <Card.Header className="flex flex-col gap-2 p-0 sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <Card.Title className="text-xl font-bold text-foreground">Triggers</Card.Title>
                    <Card.Description className="text-sm text-muted">
                        Schedules, webhooks, and record-change listeners that start this workflow.
                    </Card.Description>
                </div>
                <RequirePermission perm="workflow_triggers:create">
                    <Button
                        variant="primary"
                        onPress={() =>
                            void navigate({
                                to: '/workflows/$workflowId/triggers/new',
                                params: { workflowId },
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
                    <ThemedAlert status="danger" title="Load failed" description={error} />
                ) : null}

                {loading ? (
                    <p className="text-sm uppercase tracking-[0.14em] text-muted">
                        Loading triggers...
                    </p>
                ) : sorted.length === 0 ? (
                    <p className="text-sm text-muted">
                        No triggers yet. Add one to run this workflow on a schedule, webhook, or
                        record change.
                    </p>
                ) : (
                    <ul className="space-y-3">
                        {sorted.map((trigger) => {
                            const busy = pendingId === trigger.id;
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
                                            <p className="text-xs text-muted">
                                                Updated{' '}
                                                {new Date(trigger.updatedAt).toLocaleString()}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            {canUpdate ? (
                                                <Button
                                                    variant="outline"
                                                    isDisabled={busy}
                                                    onPress={() => void toggleEnabled(trigger)}
                                                >
                                                    {busy
                                                        ? 'Saving...'
                                                        : trigger.isEnabled
                                                            ? 'Pause'
                                                            : 'Resume'}
                                                </Button>
                                            ) : null}
                                            {canDelete ? (
                                                <Button
                                                    variant="danger"
                                                    isDisabled={busy}
                                                    onPress={() => void deleteTrigger(trigger)}
                                                >
                                                    Delete
                                                </Button>
                                            ) : null}
                                        </div>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </Card.Content>
        </Card>
    );
}
