import { useState } from 'react';
import {
    ActivityIndicator,
    FlatList,
    Pressable,
    Text,
    TextInput,
    View,
} from 'react-native';
import { Button } from 'heroui-native';
import { apiClient } from '../../lib/api/core/client';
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

export function WorkflowList({ onSelectWorkflow }: Props) {
    const { workflows, loading, error, refetch } = useWorkflows();

    const [showForm, setShowForm] = useState(false);
    const [nameInput, setNameInput] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [formError, setFormError] = useState<string | null>(null);
    const [triggering, setTriggering] = useState<string | null>(null);
    const [triggeredRunId, setTriggeredRunId] = useState<string | null>(null);

    const handleCreate = async () => {
        if (!nameInput.trim()) return;
        setFormError(null);
        setSubmitting(true);
        try {
            await apiClient.createWorkflow({ name: nameInput.trim() });
            setNameInput('');
            setShowForm(false);
            await refetch();
        } catch {
            setFormError('Unable to create workflow.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleTrigger = async (workflowId: string) => {
        setTriggering(workflowId);
        setTriggeredRunId(null);
        try {
            const result = await apiClient.triggerWorkflow(workflowId, {});
            setTriggeredRunId(result.runId);
        } catch {
            // swallow — user can retry
        } finally {
            setTriggering(null);
        }
    };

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
                <Button
                    variant="outline"
                    size="sm"
                    onPress={() => { setShowForm((v) => !v); setFormError(null); }}
                >
                    {showForm ? 'Cancel' : 'New'}
                </Button>
            </View>

            {/* New workflow form */}
            {showForm && (
                <View className="border-b border-border/60 bg-surface px-5 py-4 gap-3">
                    <TextInput
                        value={nameInput}
                        onChangeText={setNameInput}
                        placeholder="Workflow name"
                        placeholderTextColor="#9ca3af"
                        className="rounded-lg border border-border/80 bg-background px-3 py-2 text-sm text-foreground"
                    />
                    {formError && (
                        <Text className="text-xs text-danger">{formError}</Text>
                    )}
                    <Button
                        variant="primary"
                        isLoading={submitting}
                        isDisabled={submitting || nameInput.trim() === ''}
                        onPress={() => void handleCreate()}
                    >
                        {submitting ? 'Creating…' : 'Create workflow'}
                    </Button>
                </View>
            )}

            {/* Triggered run notification */}
            {triggeredRunId && (
                <View className="mx-5 mt-4 rounded-lg border border-success/25 bg-success/10 px-4 py-3">
                    <Text className="text-xs text-success">
                        Run started: <Text className="font-mono">{triggeredRunId.slice(0, 8)}</Text>
                    </Text>
                </View>
            )}

            {error && (
                <View className="mx-5 mt-4 rounded-lg border border-danger/25 bg-danger/10 px-4 py-3">
                    <Text className="text-xs text-danger">{error}</Text>
                </View>
            )}

            {/* List */}
            {!error && workflows.length === 0 && (
                <View className="flex-1 items-center justify-center px-5">
                    <Text className="text-sm text-muted">No workflows yet. Create one to get started.</Text>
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
                        <View className="mt-3 flex-row gap-2">
                            <Button
                                variant="outline"
                                size="sm"
                                isLoading={triggering === item.id}
                                isDisabled={triggering !== null}
                                onPress={(e) => { e.stopPropagation?.(); void handleTrigger(item.id); }}
                            >
                                Trigger
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                onPress={() => onSelectWorkflow(item.id)}
                            >
                                View runs
                            </Button>
                        </View>
                    </Pressable>
                )}
            />
        </View>
    );
}
