import { Redirect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Text, View } from 'react-native';
import { useAuth } from '../../features/auth';

export default function RegisterPage() {
    const { status } = useAuth();

    if (status === 'loading') {
        return (
            <View className="flex-1 items-center justify-center bg-background">
                <Text className="font-sans text-xs uppercase tracking-[2px] text-muted">Restoring session...</Text>
                <StatusBar style="auto" />
            </View>
        );
    }

    if (status === 'authenticated') {
        return <Redirect href="/" />;
    }

    return <Redirect href="/login" />;
}