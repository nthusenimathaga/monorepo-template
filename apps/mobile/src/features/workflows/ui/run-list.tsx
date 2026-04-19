import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { Button } from 'heroui-native';
import { apiClient } from '../../lib/api/core/client';
import type { RunStatus, WorkflowRun } from '../../lib/api/types/contracts';
import { useWorkflowRuns } from '../model/use-workflow-runs';

function runStatusColor(status: RunStatus) {
    switch (status) {
        case 'completed':
            return 'bg-success/15 text-success';
        case 'running':
            return 'bg-primary/15 text-primary';
        case 'failed':
            return 'bg-danger/15 text-danger';
        case 'cancelled':
            return 'bg-muted/15 text-muted';
        case 'pending':
        default:
            return 'bg-warning/15 text-warning';
    }
}

function formatDuration(startedAt?: string, completedAt?: string): string {
    if (!startedAt) return '—';
    const start = new Date(startedAt).getTime();
    const end = completedAt ? new Date(completedAt).getTime() : Date.now();
    const ms = end - start;
    if (ms < 1000) return `${ms}ms`;
    if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
    return `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s`;
}

type Props = {
    workflowId: string;
    onSelectRun: (runId: string) => void;
    onBack: () => void;
};

export function RunList({ workflowId, onSelectRun, onBack }: Props) {
    const { runs, loading, error, refetch } = useWorkflowRuns(workflowId);
    const [cancelError, setCancelError] = useState<string | null>(null);
    const [cancellingId, setCancellingId] = useState<string | null>(null);

    const handleCancel = async (runId: string) => {
        setCancelError(null);
        setCancellingId(runId);
        try {
            await apiClient.cancelRun(runId);
            await refetch();
        } catch {
            setCancelError('Unable to cancel this run. Please try again.');
        } finally {
            setCancellingId(null);
        }
    };

    if (loading) {
        return (
            <View className="flex-1 items-center justify-center bg-background">
                <ActivityIndicator />
                <Text className="mt-3 text-xs uppercase tracking-[2px] text-muted">Loading runs...</Text>
            </View>
        );
    }

    return (
        <View className="flex-1 bg-background">
            {/* Header */}
            <View className="flex-row items-center justify-between border-b border-border/60 px-5 py-4">
                <Text className="font-display text-2xl font-extrabold text-foreground">Run history</Text>
                <Button variant="outline" size="sm" onPress={onBack}>Back</Button>
            </View>

            {error && (
                <View className="mx-5 mt-4 rounded-lg border border-danger/25 bg-danger/10 px-4 py-3">
                    <Text className="text-xs text-danger">{error}</Text>
                </View>
            )}

            {cancelError && (
                <View className="mx-5 mt-4 rounded-lg border border-danger/25 bg-danger/10 px-4 py-3">
                    <Text className="text-xs text-danger">{cancelError}</Text>
                </View>
            )}

            {!error && runs.length === 0 && (
                <View className="flex-1 items-center justify-center px-5">
                    <Text className="text-sm text-muted">No runs yet. Trigger the workflow to start one.</Text>
                </View>
            )}

            <FlatList
                data={runs}
                keyExtractor={(item) => item.id}
                contentContainerClassName="px-5 py-4 gap-3"
                onRefresh={() => void refetch()}
                refreshing={loading}
                renderItem={({ item }: { item: WorkflowRun }) => (
                    <Pressable
                        onPress={() => onSelectRun(item.id)}
                        className="rounded-xl border border-border/80 bg-surface p-4 active:opacity-70"
                    >
                        <View className="flex-row items-center justify-between gap-3">
                            <Text className="font-mono text-xs text-muted">{item.id.slice(0, 8)}</Text>
                            <View className={`rounded-full px-2.5 py-0.5 ${runStatusColor(item.status)}`}>
                                <Text className="text-xs font-semibold uppercase tracking-[1.5px]">{item.status}</Text>
                            </View>
                        </View>
                        <View className="mt-2 flex-row items-center gap-4">
                            <Text className="text-xs text-muted">{item.triggerType}</Text>
                            <Text className="text-xs text-muted">
                                {item.startedAt ? new Date(item.startedAt).toLocaleTimeString() : '—'}
                            </Text>
                            <Text className="text-xs text-muted">
                                {formatDuration(item.startedAt, item.completedAt)}
                            </Text>
                        </View>
                        {(item.status === 'running' || item.status === 'pending') && (
                            <View className="mt-3">
                                <Button
                                    variant="outline"
                                    size="sm"
                                    isDisabled={cancellingId !== null}
                                    onPress={(e) => { e.stopPropagation?.(); void handleCancel(item.id); }}
                                >
                                    {cancellingId === item.id ? 'Cancelling...' : 'Cancel'}
                                </Button>
                            </View>
                        )}
                    </Pressable>
                )}
            />
        </View>
    );
}
