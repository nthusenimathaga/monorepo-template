import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../../../features/auth';
import { RunList } from '../../../../features/workflows/ui/run-list';

export default function RunsScreen() {
    const { status } = useAuth();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { workflowId } = useLocalSearchParams<{ workflowId: string }>();

    if (status === 'loading') return null;
    if (status !== 'authenticated') return <Redirect href="/login" />;

    return (
        <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
            <RunList
                workflowId={workflowId}
                onSelectRun={(runId) => router.push(`/workflows/${workflowId}/runs/${runId}`)}
                onBack={() => router.back()}
            />
        </View>
    );
}
