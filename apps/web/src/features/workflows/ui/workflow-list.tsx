import { useMemo, useState } from 'react';
import { Button, Card, Input, Label, TextField } from '@heroui/react';
import { useNavigate } from '@tanstack/react-router';
import { apiClient } from '#/lib/api/core/client';
import { ThemedAlert } from '#/features/auth/ui/themed-alert';
import { RequirePermission } from '#/features/auth/ui/require-permission';
import { usePermissions } from '#/features/auth/model/use-permissions';
import { Breadcrumbs } from '#/components/breadcrumbs';
import { useWorkflows } from '../model/use-workflows';

function statusTone(status: string) {
    if (status === 'active') return 'bg-success/10 text-success border-success/25';
    if (status === 'archived') return 'bg-warning/10 text-warning border-warning/25';
    return 'bg-muted/15 text-muted border-border';
}

function statusLabel(status: string) {
    if (status === 'archived') return 'paused';
    return status;
}

export function WorkflowList() {
    const navigate = useNavigate();
    const { workflows, loading, loadingMore, error, hasMore, refetch, loadMore } = useWorkflows();
    const { has } = usePermissions();
    const canCreate = has('workflows:create');
    const canDelete = has('workflows:delete');

    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [actionError, setActionError] = useState<string | null>(null);
    const [showArchived, setShowArchived] = useState(false);

    const sorted = useMemo(
        () =>
            [...workflows]
                .filter((workflow) => (showArchived ? true : workflow.status !== 'archived'))
                .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        [workflows, showArchived],
    );

    const archivedCount = useMemo(
        () => workflows.filter((workflow) => workflow.status === 'archived').length,
        [workflows],
    );

    const createWorkflow = async () => {
        if (!name.trim()) {
            setActionError('Workflow name is required.');
            return;
        }

        setSubmitting(true);
        setActionError(null);

        try {
            await apiClient.createWorkflow({
                name: name.trim(),
                description: description.trim() ? description.trim() : undefined,
            });
            setName('');
            setDescription('');
            await refetch();
        } catch {
            setActionError('Unable to create workflow right now.');
        } finally {
            setSubmitting(false);
        }
    };

    const removeWorkflow = async (workflowId: string) => {
        setActionError(null);

        try {
            await apiClient.deleteWorkflow(workflowId);
            await refetch();
        } catch {
            setActionError('Unable to delete workflow right now.');
        }
    };

    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            <Breadcrumbs items={[{ label: 'Automations' }]} />
            <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                <Card.Header className="flex flex-col items-start gap-2 p-0">
                    <Card.Title className="font-display text-3xl font-extrabold text-black">Automations</Card.Title>
                    <Card.Description className="text-sm text-muted">
                        Create and manage automations for your tenant.
                    </Card.Description>
                </Card.Header>
                <Card.Content className="mt-5 space-y-4 p-0">
                    <RequirePermission perm="workflows:create">
                        <form
                            className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
                            onSubmit={(event) => {
                                event.preventDefault();
                                void createWorkflow();
                            }}
                        >
                            <TextField isRequired variant="secondary">
                                <Label className="text-sm font-semibold text-foreground">Name</Label>
                                <Input
                                    className="h-11 border-border/90 bg-background"
                                    placeholder="Weekly Intake Review"
                                    value={name}
                                    onChange={(event) => {
                                        setName(event.target.value);
                                        setActionError(null);
                                    }}
                                />
                            </TextField>
                            <TextField variant="secondary">
                                <Label className="text-sm font-semibold text-foreground">Description (optional)</Label>
                                <Input
                                    className="h-11 border-border/90 bg-background"
                                    placeholder="Processes new intake submissions"
                                    value={description}
                                    onChange={(event) => {
                                        setDescription(event.target.value);
                                        setActionError(null);
                                    }}
                                />
                            </TextField>
                            <div className="flex items-end">
                                <Button type="submit" variant="primary" className="h-11 w-full sm:w-auto" isDisabled={submitting || !canCreate}>
                                    {submitting ? 'Creating...' : 'New automation'}
                                </Button>
                            </div>
                        </form>
                    </RequirePermission>

                    {actionError ? <ThemedAlert status="danger" title="Action failed" description={actionError} /> : null}
                    {error ? <ThemedAlert status="danger" title="Load failed" description={error} /> : null}
                </Card.Content>
            </Card>

            <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                <Card.Content className="space-y-4 p-0">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-sm font-semibold text-foreground">
                            {showArchived
                                ? `All automations (${workflows.length})`
                                : `Active automations (${workflows.length - archivedCount})`}
                        </p>
                        <label className="flex items-center gap-2 text-xs font-medium text-muted">
                            <input
                                type="checkbox"
                                className="size-4 rounded border-border/80 bg-background accent-foreground"
                                checked={showArchived}
                                onChange={(event) => setShowArchived(event.target.checked)}
                            />
                            Show archived{archivedCount > 0 ? ` (${archivedCount})` : ''}
                        </label>
                    </div>
                    {loading ? (
                        <p className="text-sm uppercase tracking-[0.14em] text-muted">Loading automations...</p>
                    ) : sorted.length === 0 ? (
                        <p className="text-sm text-muted">No automations yet. Create one above to get started.</p>
                    ) : (
                        <ul className="space-y-3">
                            {sorted.map((workflow) => (
                                <li key={workflow.id} className="rounded-xl border border-border/80 bg-background p-4">
                                    <div className="flex flex-wrap items-start justify-between gap-3">
                                        <div className="space-y-2">
                                            <p className="text-base font-semibold text-foreground">{workflow.name}</p>
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span
                                                    className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] ${statusTone(workflow.status)}`}
                                                >
                                                    {statusLabel(workflow.status)}
                                                </span>
                                                <span className="text-xs text-muted">Updated {new Date(workflow.updatedAt).toLocaleString()}</span>
                                            </div>
                                            {workflow.description ? (
                                                <p className="text-sm leading-6 text-muted">{workflow.description}</p>
                                            ) : null}
                                        </div>

                                        <div className="flex items-center gap-2">
                                            <Button
                                                variant="outline"
                                                onPress={() =>
                                                    void navigate({
                                                        to: '/automations/$automationId',
                                                        params: { automationId: workflow.id },
                                                    })
                                                }
                                            >
                                                Open
                                            </Button>
                                            {canDelete ? (
                                                <Button variant="danger" onPress={() => void removeWorkflow(workflow.id)}>
                                                    Delete
                                                </Button>
                                            ) : null}
                                        </div>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                    {hasMore && !loading ? (
                        <div className="flex justify-center pt-2">
                            <Button
                                variant="outline"
                                onPress={() => void loadMore()}
                                isDisabled={loadingMore}
                            >
                                {loadingMore ? 'Loading...' : 'Load more'}
                            </Button>
                        </div>
                    ) : null}
                </Card.Content>
            </Card>
        </div>
    );
}
