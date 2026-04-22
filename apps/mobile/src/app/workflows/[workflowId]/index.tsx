import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../../features/auth';
import { WorkflowDetail } from '../../../features/workflows/ui/workflow-detail';

export default function WorkflowDetailScreen() {
    const { status } = useAuth();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { workflowId } = useLocalSearchParams<{ workflowId: string }>();

    if (status === 'loading') return null;
    if (status !== 'authenticated') return <Redirect href="/login" />;

    return (
        <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
            <WorkflowDetail
                workflowId={workflowId}
                onBack={() => router.back()}
                onViewRuns={(id) => router.push(`/workflows/${id}/runs`)}
                onViewRun={(id, runId) => router.push(`/workflows/${id}/runs/${runId}`)}
            />
        </View>
    );
}
