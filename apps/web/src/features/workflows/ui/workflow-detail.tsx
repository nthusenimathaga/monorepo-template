import { useMemo, useState } from 'react';
import { Button, Card } from '@heroui/react';
import { useNavigate } from '@tanstack/react-router';
import { apiClient } from '#/lib/api/core/client';
import { getApiErrorMessage } from '#/lib/api/core/errors';
import type { WorkflowVersion } from '#/lib/api/types/contracts';
import { ThemedAlert } from '#/features/auth/ui/themed-alert';
import { usePermissions } from '#/features/auth/model/use-permissions';
import { useWorkflow } from '../model/use-workflow';

function versionTone(status: string) {
    if (status === 'published') return 'bg-success/10 text-success border-success/25';
    return 'bg-muted/15 text-muted border-border';
}

export function WorkflowDetail({ workflowId }: { workflowId: string }) {
    const navigate = useNavigate();
    const { workflow, versions, loading, error, refetch } = useWorkflow(workflowId);
    const { has } = usePermissions();
    const canCreateVersion = has('workflows:create');
    const canTrigger = has('workflows:trigger');
    const canPublish = has('workflows:publish');

    const [actionError, setActionError] = useState<string | null>(null);
    const [triggeredRunId, setTriggeredRunId] = useState<string | null>(null);
    const [triggering, setTriggering] = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [publishingVersionId, setPublishingVersionId] = useState<string | null>(null);

    const latestDraft = useMemo<WorkflowVersion | null>(() => {
        const drafts = versions.filter((version) => version.status === 'draft');
        if (drafts.length === 0) {
            return null;
        }

        return drafts.sort((a, b) => b.version - a.version)[0] ?? null;
    }, [versions]);

    const sortedVersions = useMemo(
        () => [...versions].sort((a, b) => b.version - a.version),
        [versions],
    );

    const triggerLatest = async () => {
        setActionError(null);
        setTriggeredRunId(null);
        setTriggering(true);

        try {
            const result = await apiClient.triggerWorkflow(workflowId, {});
            if (!result.runId) {
                setActionError('Workflow trigger response was missing a run id.');
                return;
            }
            setTriggeredRunId(result.runId);
        } catch (error) {
            setActionError(getApiErrorMessage(error, 'Unable to trigger this workflow right now.'));
        } finally {
            setTriggering(false);
        }
    };

    const publishLatestDraft = async () => {
        if (!latestDraft) {
            setActionError('No draft version available to publish.');
            return;
        }

        setActionError(null);
        setPublishing(true);

        try {
            await apiClient.publishVersion(latestDraft.id);
            await refetch();
        } catch (error) {
            setActionError(getApiErrorMessage(error, 'Unable to publish the latest draft right now.'));
        } finally {
            setPublishing(false);
        }
    };

    const publishVersion = async (versionId: string) => {
        setActionError(null);
        setPublishingVersionId(versionId);
        try {
            await apiClient.publishVersion(versionId);
            await refetch();
        } catch (error) {
            setActionError(getApiErrorMessage(error, 'Unable to publish version right now.'));
        } finally {
            setPublishingVersionId(null);
        }
    };

    if (loading) {
        return (
            <div className="mx-auto w-full max-w-5xl">
                <p className="text-sm uppercase tracking-[0.14em] text-muted">Loading workflow detail...</p>
            </div>
        );
    }

    if (error || !workflow) {
        return (
            <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
                <ThemedAlert status="danger" title="Workflow unavailable" description={error ?? 'Workflow not found.'} />
                <Button variant="outline" className="w-fit" onPress={() => void navigate({ to: '/workflows' })}>
                    Back to workflows
                </Button>
            </div>
        );
    }

    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                <Card.Header className="flex flex-col gap-2 p-0">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <Card.Title className="font-display text-3xl font-extrabold text-black">{workflow.name}</Card.Title>
                        <span className="inline-flex rounded-full border border-border bg-muted/15 px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                            {workflow.status}
                        </span>
                    </div>
                    <Card.Description className="text-sm text-muted">
                        {workflow.description || 'No description yet.'}
                    </Card.Description>
                </Card.Header>
                <Card.Content className="mt-5 flex flex-wrap gap-3 p-0">
                    {canCreateVersion ? (
                        <Button
                            variant="primary"
                            onPress={() =>
                                void navigate({
                                    to: '/workflows/$workflowId/versions/new',
                                    params: { workflowId },
                                })
                            }
                        >
                            Create version
                        </Button>
                    ) : null}
                    {canTrigger ? (
                        <Button variant="primary" onPress={() => void triggerLatest()} isDisabled={triggering}>
                            {triggering ? 'Triggering...' : 'Trigger workflow'}
                        </Button>
                    ) : null}
                    <Button
                        variant="outline"
                        onPress={() =>
                            void navigate({
                                to: '/workflows/$workflowId/runs',
                                params: { workflowId },
                            })
                        }
                    >
                        View runs
                    </Button>
                    {canPublish ? (
                        <Button variant="outline" onPress={() => void publishLatestDraft()} isDisabled={!latestDraft || publishing}>
                            {publishing ? 'Publishing...' : 'Publish latest draft'}
                        </Button>
                    ) : null}
                    <Button variant="outline" onPress={() => void navigate({ to: '/workflows' })}>
                        Back to list
                    </Button>
                </Card.Content>
            </Card>

            {triggeredRunId ? (
                <div className="flex flex-wrap items-center gap-3">
                    <ThemedAlert status="success" title="Workflow triggered" description={`Run ID: ${triggeredRunId}`} />
                    <Button
                        variant="outline"
                        onPress={() =>
                            void navigate({
                                to: '/workflows/$workflowId/runs/$runId',
                                params: { workflowId, runId: triggeredRunId },
                            })
                        }
                    >
                        Open run
                    </Button>
                </div>
            ) : null}
            {actionError ? <ThemedAlert status="danger" title="Action failed" description={actionError} /> : null}

            <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                <Card.Header className="p-0">
                    <Card.Title className="text-xl font-bold text-foreground">Versions</Card.Title>
                </Card.Header>
                <Card.Content className="mt-4 p-0">
                    {sortedVersions.length === 0 ? (
                        <p className="text-sm text-muted">No versions created yet.</p>
                    ) : (
                        <ul className="space-y-3">
                            {sortedVersions.map((version) => (
                                <li key={version.id} className="rounded-xl border border-border/80 bg-background p-4">
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <div className="space-y-1">
                                            <p className="text-sm font-semibold text-foreground">Version {version.version}</p>
                                            <p className="text-xs text-muted">Created {new Date(version.createdAt).toLocaleString()}</p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span
                                                className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] ${versionTone(version.status)}`}
                                            >
                                                {version.status}
                                            </span>
                                            {version.status === 'draft' && canPublish ? (
                                                <Button
                                                    variant="outline"
                                                    isLoading={publishingVersionId === version.id}
                                                    isDisabled={
                                                        publishing || publishingVersionId !== null
                                                    }
                                                    onPress={() => void publishVersion(version.id)}
                                                >
                                                    {publishingVersionId === version.id ? 'Publishing...' : 'Publish'}
                                                </Button>
                                            ) : null}
                                        </div>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </Card.Content>
            </Card>
        </div>
    );
}
