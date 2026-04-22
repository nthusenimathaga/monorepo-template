import { useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { Button } from 'heroui-native';
import { apiClient } from '../../lib/api/core/client';
import type { WorkflowVersion } from '../../lib/api/types/contracts';
import { RequirePermission } from '../../auth/ui/require-permission';
import { useWorkflow } from '../model/use-workflow';

type Props = {
    workflowId: string;
    onBack: () => void;
    onViewRuns: (workflowId: string) => void;
    onViewRun: (workflowId: string, runId: string) => void;
};

function statusTone(status: string) {
    switch (status) {
        case 'active':
            return 'bg-success/15 text-success';
        case 'archived':
            return 'bg-muted/15 text-muted';
        case 'draft':
        default:
            return 'bg-warning/15 text-warning';
    }
}

function versionTone(status: WorkflowVersion['status']) {
    return status === 'published'
        ? 'bg-success/15 text-success'
        : 'bg-muted/15 text-muted';
}

/**
 * Read-only workflow detail screen for mobile. Surfaces metadata and
 * the Trigger action (gated by `workflows:trigger`). Authoring
 * (create/edit versions, publish, archive) remains web-only.
 */
export function WorkflowDetail({ workflowId, onBack, onViewRuns, onViewRun }: Props) {
    const { workflow, versions, loading, error, refetch } = useWorkflow(workflowId);

    const [triggering, setTriggering] = useState(false);
    const [triggerError, setTriggerError] = useState<string | null>(null);
    const [triggeredRunId, setTriggeredRunId] = useState<string | null>(null);

    const sortedVersions = useMemo(
        () => [...versions].sort((a, b) => b.version - a.version),
        [versions],
    );
    const publishedVersion = useMemo(
        () => sortedVersions.find((v) => v.status === 'published') ?? null,
        [sortedVersions],
    );

    const handleTrigger = async () => {
        setTriggering(true);
        setTriggerError(null);
        setTriggeredRunId(null);
        try {
            const result = await apiClient.triggerWorkflow(workflowId, {});
            setTriggeredRunId(result.runId);
            await refetch();
        } catch {
            setTriggerError('Unable to trigger this workflow right now.');
        } finally {
            setTriggering(false);
        }
    };

    if (loading) {
        return (
            <View className="flex-1 items-center justify-center bg-background">
                <ActivityIndicator />
                <Text className="mt-3 text-xs uppercase tracking-[2px] text-muted">Loading workflow...</Text>
            </View>
        );
    }

    if (error || !workflow) {
        return (
            <View className="flex-1 bg-background">
                <View className="flex-row items-center justify-between border-b border-border/60 px-5 py-4">
                    <Text className="font-display text-2xl font-extrabold text-foreground">Workflow</Text>
                    <Button variant="outline" size="sm" onPress={onBack}>Back</Button>
                </View>
                <View className="mx-5 mt-4 rounded-lg border border-danger/25 bg-danger/10 px-4 py-3">
                    <Text className="text-xs text-danger">{error ?? 'Workflow not found.'}</Text>
                </View>
            </View>
        );
    }

    return (
        <View className="flex-1 bg-background">
            <View className="flex-row items-center justify-between border-b border-border/60 px-5 py-4">
                <Text className="font-display text-2xl font-extrabold text-foreground" numberOfLines={1}>
                    {workflow.name}
                </Text>
                <Button variant="outline" size="sm" onPress={onBack}>Back</Button>
            </View>

            <ScrollView
                contentContainerClassName="px-5 py-4 gap-4"
                onScrollBeginDrag={() => { /* no-op, list is small */ }}
            >
                {/* Summary card */}
                <View className="rounded-xl border border-border/80 bg-surface p-4 gap-3">
                    <View className="flex-row items-center justify-between gap-3">
                        <Text className="font-mono text-xs text-muted" numberOfLines={1}>
                            {workflow.id}
                        </Text>
                        <View className={`rounded-full px-2.5 py-0.5 ${statusTone(workflow.status)}`}>
                            <Text className="text-xs font-semibold uppercase tracking-[1.5px]">
                                {workflow.status}
                            </Text>
                        </View>
                    </View>
                    {workflow.description ? (
                        <Text className="text-sm text-foreground">{workflow.description}</Text>
                    ) : (
                        <Text className="text-xs text-muted">No description.</Text>
                    )}
                    <View className="flex-row justify-between gap-3">
                        <Text className="text-xs font-semibold uppercase tracking-[1px] text-muted">Updated</Text>
                        <Text className="flex-1 text-right text-xs text-foreground">
                            {new Date(workflow.updatedAt).toLocaleString()}
                        </Text>
                    </View>
                    <View className="flex-row justify-between gap-3">
                        <Text className="text-xs font-semibold uppercase tracking-[1px] text-muted">Published</Text>
                        <Text className="flex-1 text-right text-xs text-foreground">
                            {publishedVersion
                                ? `v${publishedVersion.version}`
                                : 'No published version'}
                        </Text>
                    </View>
                </View>

                {/* Trigger result / error */}
                {triggeredRunId ? (
                    <View className="rounded-lg border border-success/25 bg-success/10 px-4 py-3">
                        <Text className="text-xs text-success">
                            Run started: <Text className="font-mono">{triggeredRunId.slice(0, 8)}</Text>
                        </Text>
                        <View className="mt-2">
                            <Button
                                variant="outline"
                                size="sm"
                                onPress={() => onViewRun(workflowId, triggeredRunId)}
                            >
                                Open run trace
                            </Button>
                        </View>
                    </View>
                ) : null}
                {triggerError ? (
                    <View className="rounded-lg border border-danger/25 bg-danger/10 px-4 py-3">
                        <Text className="text-xs text-danger">{triggerError}</Text>
                    </View>
                ) : null}

                {/* Actions */}
                <View className="gap-3">
                    <RequirePermission
                        perm="workflows:trigger"
                        fallback={
                            <View className="rounded-lg border border-border/80 bg-surface px-4 py-3">
                                <Text className="text-xs text-muted">
                                    You don&rsquo;t have permission to trigger this workflow.
                                </Text>
                            </View>
                        }
                    >
                        <Button
                            variant="primary"
                            isDisabled={triggering || !publishedVersion}
                            onPress={() => void handleTrigger()}
                        >
                            {triggering
                                ? 'Triggering…'
                                : publishedVersion
                                    ? 'Trigger workflow'
                                    : 'No published version to trigger'}
                        </Button>
                    </RequirePermission>

                    <Button variant="outline" onPress={() => onViewRuns(workflowId)}>
                        View runs
                    </Button>
                </View>

                {/* Versions */}
                <View className="gap-2">
                    <Text className="text-xs font-semibold uppercase tracking-[1.5px] text-muted">
                        Versions ({sortedVersions.length})
                    </Text>
                    {sortedVersions.length === 0 ? (
                        <View className="rounded-xl border border-border/80 bg-surface p-4">
                            <Text className="text-xs text-muted">No versions yet.</Text>
                        </View>
                    ) : (
                        sortedVersions.map((version) => (
                            <View
                                key={version.id}
                                className="flex-row items-center justify-between rounded-xl border border-border/80 bg-surface px-4 py-3"
                            >
                                <Text className="font-mono text-xs text-foreground">v{version.version}</Text>
                                <View className={`rounded-full px-2.5 py-0.5 ${versionTone(version.status)}`}>
                                    <Text className="text-xs font-semibold uppercase tracking-[1.5px]">
                                        {version.status}
                                    </Text>
                                </View>
                            </View>
                        ))
                    )}
                </View>
            </ScrollView>
        </View>
    );
}
