import { Redirect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { View } from 'react-native';
import { useAuth } from '../../features/auth';
import { WorkflowList } from '../../features/workflows/ui/workflow-list';

export default function WorkflowsScreen() {
    const { status } = useAuth();
    const router = useRouter();
    const insets = useSafeAreaInsets();

    if (status === 'loading') return null;
    if (status !== 'authenticated') return <Redirect href="/login" />;

    return (
        <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
            <WorkflowList
                onSelectWorkflow={(workflowId) =>
                    router.push(`/workflows/${workflowId}/runs`)
                }
            />
        </View>
    );
}
