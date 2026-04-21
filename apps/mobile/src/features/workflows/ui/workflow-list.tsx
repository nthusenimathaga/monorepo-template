import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import type { Workflow, WorkflowStatus } from '../../lib/api/types/contracts';
import { useWorkflows } from '../model/use-workflows';

function statusColor(status: WorkflowStatus) {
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

type Props = {
    onSelectWorkflow: (workflowId: string) => void;
};

/**
 * Read-only list of workflows. Authoring (create/edit/publish) stays on web;
 * mobile is scoped to triggering + monitoring. Tapping a row opens the
 * workflow detail screen.
 */
export function WorkflowList({ onSelectWorkflow }: Props) {
    const { workflows, loading, error, refetch } = useWorkflows();

    if (loading) {
        return (
            <View className="flex-1 items-center justify-center bg-background">
                <ActivityIndicator />
                <Text className="mt-3 text-xs uppercase tracking-[2px] text-muted">Loading workflows...</Text>
            </View>
        );
    }

    return (
        <View className="flex-1 bg-background">
            {/* Header */}
            <View className="flex-row items-center justify-between border-b border-border/60 px-5 py-4">
                <Text className="font-display text-2xl font-extrabold text-foreground">Workflows</Text>
            </View>

            {error && (
                <View className="mx-5 mt-4 rounded-lg border border-danger/25 bg-danger/10 px-4 py-3">
                    <Text className="text-xs text-danger">{error}</Text>
                </View>
            )}

            {/* Empty state */}
            {!error && workflows.length === 0 && (
                <View className="flex-1 items-center justify-center px-5">
                    <Text className="text-sm text-muted">
                        No workflows yet. Create one from the web app to get started.
                    </Text>
                </View>
            )}

            <FlatList
                data={workflows}
                keyExtractor={(item) => item.id}
                contentContainerClassName="px-5 py-4 gap-3"
                onRefresh={() => void refetch()}
                refreshing={loading}
                renderItem={({ item }: { item: Workflow }) => (
                    <Pressable
                        onPress={() => onSelectWorkflow(item.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`Open workflow ${item.name}`}
                        className="rounded-xl border border-border/80 bg-surface p-4 active:opacity-70"
                    >
                        <View className="flex-row items-start justify-between gap-3">
                            <View className="flex-1 gap-1">
                                <Text className="font-semibold text-foreground">{item.name}</Text>
                                {item.description ? (
                                    <Text className="text-xs text-muted" numberOfLines={2}>{item.description}</Text>
                                ) : null}
                            </View>
                            <View className={`rounded-full px-2.5 py-0.5 ${statusColor(item.status)}`}>
                                <Text className="text-xs font-semibold uppercase tracking-[1.5px]">{item.status}</Text>
                            </View>
                        </View>
                    </Pressable>
                )}
            />
        </View>
    );
}
