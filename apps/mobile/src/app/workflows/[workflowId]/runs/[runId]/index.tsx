import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import {
    ActivityIndicator,
    Pressable,
    RefreshControl,
    ScrollView,
    Text,
    View,
} from 'react-native';
import { Button } from 'heroui-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../../../features/auth';
import { apiClient } from '../../../../lib/api/core/client';
import type {
    RunStatus,
    WorkflowRun,
    WorkflowRunLog,
    WorkflowRunStep,
} from '../../../../lib/api/types/contracts';
import { formatJsonForDisplay } from '../../../../features/workflows/lib/redact';

const POLL_INTERVAL_MS = 3000;
const ACTIVE_STATUSES: ReadonlySet<RunStatus> = new Set(['pending', 'running']);

function runStatusColor(status: RunStatus) {
    switch (status) {
        case 'completed': return 'bg-success/15 text-success';
        case 'running': return 'bg-primary/15 text-primary';
        case 'failed': return 'bg-danger/15 text-danger';
        case 'cancelled': return 'bg-muted/15 text-muted';
        default: return 'bg-warning/15 text-warning';
    }
}

function StepCard({ step }: { step: WorkflowRunStep }) {
    const [open, setOpen] = useState(false);
    const inputText = useMemo(() => formatJsonForDisplay(step.input), [step.input]);
    const outputText = useMemo(() => formatJsonForDisplay(step.output), [step.output]);

    return (
        <View className="rounded-xl border border-border/80 bg-surface">
            <Pressable
                onPress={() => setOpen((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel={`${open ? 'Collapse' : 'Expand'} step ${step.stepId}`}
                accessibilityState={{ expanded: open }}
                className="flex-row items-center justify-between gap-3 px-4 py-3"
            >
                <View className="flex-1 gap-1">
                    <View className="flex-row items-center gap-2">
                        <View className={`rounded-full px-2 py-0.5 ${runStatusColor(step.status)}`}>
                            <Text className="text-[10px] font-semibold uppercase tracking-[1.2px]">
                                {step.status}
                            </Text>
                        </View>
                        <Text className="font-mono text-xs text-foreground">{step.stepId}</Text>
                    </View>
                    <View className="flex-row items-center gap-3">
                        <Text className="text-xs text-muted">{step.stepType}</Text>
                        {step.attempt > 1 ? (
                            <Text className="text-xs text-muted">attempt {step.attempt}</Text>
                        ) : null}
                    </View>
                </View>
                <Text className="text-xs text-muted">{open ? '▲' : '▼'}</Text>
            </Pressable>

            {open ? (
                <View className="gap-3 border-t border-border/40 px-4 pb-4 pt-3">
                    {step.error ? (
                        <View>
                            <Text className="mb-1 text-[10px] font-semibold uppercase tracking-[1.2px] text-danger">
                                Error
                            </Text>
                            <View className="rounded-md bg-danger/10 px-3 py-2">
                                <Text className="text-xs text-danger">{step.error}</Text>
                            </View>
                        </View>
                    ) : null}
                    {inputText !== null ? (
                        <View>
                            <Text className="mb-1 text-[10px] font-semibold uppercase tracking-[1.2px] text-muted">
                                Input
                            </Text>
                            <ScrollView horizontal className="rounded-md bg-muted/10">
                                <Text className="px-3 py-2 font-mono text-xs text-foreground">
                                    {inputText}
                                </Text>
                            </ScrollView>
                        </View>
                    ) : null}
                    {outputText !== null ? (
                        <View>
                            <Text className="mb-1 text-[10px] font-semibold uppercase tracking-[1.2px] text-muted">
                                Output
                            </Text>
                            <ScrollView horizontal className="rounded-md bg-muted/10">
                                <Text className="px-3 py-2 font-mono text-xs text-foreground">
                                    {outputText}
                                </Text>
                            </ScrollView>
                        </View>
                    ) : null}
                </View>
            ) : null}
        </View>
    );
}

function LogRow({ log }: { log: WorkflowRunLog }) {
    const levelColor =
        log.level === 'error'
            ? 'text-danger'
            : log.level === 'warn'
                ? 'text-warning'
                : 'text-muted';
    return (
        <View className="flex-row gap-2 border-b border-border/20 px-3 py-1.5">
            <Text className="font-mono text-[10px] text-muted/60">
                {new Date(log.createdAt).toLocaleTimeString()}
            </Text>
            <Text className={`w-10 font-mono text-[10px] font-semibold uppercase ${levelColor}`}>
                {log.level}
            </Text>
            <Text className="flex-1 font-mono text-[11px] text-foreground">{log.message}</Text>
        </View>
    );
}

export default function RunDetailScreen() {
    const { status } = useAuth();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { workflowId, runId } = useLocalSearchParams<{ workflowId: string; runId: string }>();

    const [run, setRun] = useState<WorkflowRun | null>(null);
    const [steps, setSteps] = useState<WorkflowRunStep[]>([]);
    const [logs, setLogs] = useState<WorkflowRunLog[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [cancelling, setCancelling] = useState(false);

    const requestIdRef = useRef(0);

    const fetchRun = useCallback(
        async (silent: boolean) => {
            if (!runId) return;
            const reqId = ++requestIdRef.current;
            if (!silent) setError(null);
            try {
                const [runResult, logsResult] = await Promise.all([
                    apiClient.getRun(runId),
                    apiClient.getRunLogs(runId),
                ]);
                if (requestIdRef.current !== reqId) return;
                setRun(runResult.run);
                setSteps(runResult.steps);
                setLogs(logsResult.logs);
            } catch {
                if (requestIdRef.current !== reqId) return;
                if (!silent) setError('Unable to load this run.');
            } finally {
                if (requestIdRef.current === reqId && !silent) {
                    setLoading(false);
                }
            }
        },
        [runId],
    );

    useEffect(() => {
        setLoading(true);
        void fetchRun(false);
    }, [fetchRun]);

    // Silent polling while the run is in a non-terminal state.
    useEffect(() => {
        if (!run) return;
        if (!ACTIVE_STATUSES.has(run.status)) return;
        const id = setInterval(() => {
            void fetchRun(true);
        }, POLL_INTERVAL_MS);
        return () => clearInterval(id);
    }, [fetchRun, run]);

    const onRefresh = useCallback(async () => {
        setRefreshing(true);
        await fetchRun(true);
        setRefreshing(false);
    }, [fetchRun]);

    const handleCancel = useCallback(async () => {
        if (!run) return;
        setActionError(null);
        setCancelling(true);
        try {
            await apiClient.cancelRun(run.id);
            await fetchRun(true);
        } catch {
            setActionError('Unable to cancel this run. Please try again.');
        } finally {
            setCancelling(false);
        }
    }, [fetchRun, run]);

    if (status === 'loading') return null;
    if (status !== 'authenticated') return <Redirect href="/login" />;

    return (
        <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
            <View className="flex-row items-center justify-between border-b border-border/60 px-5 py-4">
                <Text className="font-display text-2xl font-extrabold text-foreground">Run trace</Text>
                <Button variant="outline" size="sm" onPress={() => router.back()}>Back</Button>
            </View>

            {loading ? (
                <View className="flex-1 items-center justify-center">
                    <ActivityIndicator />
                    <Text className="mt-3 text-xs uppercase tracking-[2px] text-muted">Loading run...</Text>
                </View>
            ) : error || !run ? (
                <View className="flex-1 gap-3 px-5 py-4">
                    <View className="rounded-lg border border-danger/25 bg-danger/10 px-4 py-3">
                        <Text className="text-xs text-danger">{error ?? 'Run not found.'}</Text>
                    </View>
                    <Button variant="outline" onPress={() => router.back()}>Back</Button>
                </View>
            ) : (
                <ScrollView
                    contentContainerClassName="px-5 py-4 gap-4"
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
                >
                    <View className="rounded-xl border border-border/80 bg-surface p-4 gap-3">
                        <View className="flex-row items-center justify-between">
                            <Text className="font-mono text-xs text-muted">{run.id}</Text>
                            <View className={`rounded-full px-2.5 py-0.5 ${runStatusColor(run.status)}`}>
                                <Text className="text-xs font-semibold uppercase tracking-[1.5px]">{run.status}</Text>
                            </View>
                        </View>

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

                    {actionError ? (
                        <View className="rounded-lg border border-danger/25 bg-danger/10 px-4 py-3">
                            <Text className="text-xs text-danger">{actionError}</Text>
                        </View>
                    ) : null}

                    {ACTIVE_STATUSES.has(run.status) ? (
                        <Button
                            variant="outline"
                            isDisabled={cancelling}
                            onPress={() => void handleCancel()}
                        >
                            {cancelling ? 'Cancelling...' : 'Cancel run'}
                        </Button>
                    ) : null}

                    <View className="gap-2">
                        <Text className="text-xs font-semibold uppercase tracking-[1.5px] text-muted">
                            Steps ({steps.length})
                        </Text>
                        {steps.length === 0 ? (
                            <View className="rounded-xl border border-border/80 bg-surface p-4">
                                <Text className="text-xs text-muted">No step data recorded for this run.</Text>
                            </View>
                        ) : (
                            steps.map((step) => <StepCard key={step.id} step={step} />)
                        )}
                    </View>

                    <View className="gap-2">
                        <Text className="text-xs font-semibold uppercase tracking-[1.5px] text-muted">
                            Logs ({logs.length})
                        </Text>
                        {logs.length === 0 ? (
                            <View className="rounded-xl border border-border/80 bg-surface p-4">
                                <Text className="text-xs text-muted">No logs recorded for this run.</Text>
                            </View>
                        ) : (
                            <View className="rounded-xl border border-border/80 bg-surface">
                                {logs.map((log) => <LogRow key={log.id} log={log} />)}
                            </View>
                        )}
                    </View>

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
