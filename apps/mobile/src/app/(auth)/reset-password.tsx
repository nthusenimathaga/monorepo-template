import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Card } from 'heroui-native';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ResetPasswordForm, useAuth } from '../../features/auth';

export default function ResetPasswordPage() {
    const insets = useSafeAreaInsets();
    const { status } = useAuth();
    const params = useLocalSearchParams<{ token?: string }>();
    const token = typeof params.token === 'string' ? params.token : '';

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

    return (
        <View className="flex-1 bg-background" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
            <View className="flex-1 justify-center px-5 py-8">
                <Card className="mx-auto w-full max-w-md border border-border bg-surface">
                    <Card.Body className="p-6">
                        <Card.Title className="font-heading text-3xl text-foreground">Reset password</Card.Title>
                        <Card.Description className="mt-2 text-xs uppercase tracking-[2px] text-muted">
                            BMS control portal
                        </Card.Description>

                        <View className="mt-6">
                            <ResetPasswordForm initialToken={token} onBackToLogin={() => router.replace('/login')} />
                        </View>
                    </Card.Body>
                </Card>
            </View>
            <StatusBar style="auto" />
        </View>
    );
}
