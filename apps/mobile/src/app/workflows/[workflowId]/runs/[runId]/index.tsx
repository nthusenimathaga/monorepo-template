import { useCallback, useEffect, useState } from 'react';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import {
    ActivityIndicator,
    ScrollView,
    Text,
    View,
} from 'react-native';
import { Button } from 'heroui-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../../../features/auth';
import { apiClient } from '../../../../lib/api/core/client';
import type { RunStatus, WorkflowRun } from '../../../../lib/api/types/contracts';

function runStatusColor(status: RunStatus) {
    switch (status) {
        case 'completed': return 'bg-success/15 text-success';
        case 'running': return 'bg-primary/15 text-primary';
        case 'failed': return 'bg-danger/15 text-danger';
        case 'cancelled': return 'bg-muted/15 text-muted';
        default: return 'bg-warning/15 text-warning';
    }
}

export default function RunDetailScreen() {
    const { status } = useAuth();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { workflowId, runId } = useLocalSearchParams<{ workflowId: string; runId: string }>();

    const [run, setRun] = useState<WorkflowRun | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const fetchRun = useCallback(async () => {
        if (!runId) return;
        setLoading(true);
        setError(null);
        try {
            const result = await apiClient.getRun(runId);
            setRun(result.run);
        } catch {
            setError('Unable to load this run.');
        } finally {
            setLoading(false);
        }
    }, [runId]);

    useEffect(() => { void fetchRun(); }, [fetchRun]);

    if (status === 'loading') return null;
    if (status !== 'authenticated') return <Redirect href="/login" />;

    return (
        <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
            {/* Header */}
            <View className="flex-row items-center justify-between border-b border-border/60 px-5 py-4">
                <Text className="font-display text-2xl font-extrabold text-foreground">Run status</Text>
                <Button variant="outline" size="sm" onPress={() => router.back()}>Back</Button>
            </View>

            {loading && (
                <View className="flex-1 items-center justify-center">
                    <ActivityIndicator />
                    <Text className="mt-3 text-xs uppercase tracking-[2px] text-muted">Loading run...</Text>
                </View>
            )}

            {!loading && error && (
                <View className="mx-5 mt-4 rounded-lg border border-danger/25 bg-danger/10 px-4 py-3">
                    <Text className="text-xs text-danger">{error}</Text>
                </View>
            )}

            {!loading && run && (
                <ScrollView contentContainerClassName="px-5 py-4 gap-4">
                    {/* Run ID */}
                    <View className="rounded-xl border border-border/80 bg-surface p-4 gap-3">
                        <View className="flex-row items-center justify-between">
                            <Text className="font-mono text-xs text-muted">{run.id}</Text>
                            <View className={`rounded-full px-2.5 py-0.5 ${runStatusColor(run.status)}`}>
                                <Text className="text-xs font-semibold uppercase tracking-[1.5px]">{run.status}</Text>
                            </View>
                        </View>

                        {/* Metadata rows */}
                        {[
                            { label: 'Trigger', value: run.triggerType },
                            { label: 'Started', value: run.startedAt ? new Date(run.startedAt).toLocaleString() : '—' },
                            { label: 'Completed', value: run.completedAt ? new Date(run.completedAt).toLocaleString() : '—' },
                        ].map(({ label, value }) => (
                            <View key={label} className="flex-row justify-between gap-3">
                                <Text className="text-xs font-semibold uppercase tracking-[1px] text-muted">{label}</Text>
                                <Text className="flex-1 text-right text-xs text-foreground">{value}</Text>
                            </View>
                        ))}
                    </View>

                    {/* Actions */}
                    {(run.status === 'running' || run.status === 'pending') && (
                        <Button
                            variant="outline"
                            onPress={() => {
                                void apiClient.cancelRun(run.id).then(() => void fetchRun());
                            }}
                        >
                            Cancel run
                        </Button>
                    )}

                    <Button
                        variant="outline"
                        onPress={() => router.push(`/workflows/${workflowId}/runs`)}
                    >
                        All runs for this workflow
                    </Button>
                </ScrollView>
            )}
        </View>
    );
}
