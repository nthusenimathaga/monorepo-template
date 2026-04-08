import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Button, Card } from 'heroui-native';
import { Linking, Pressable, Text, View } from 'react-native';
import { useEffect } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../features/auth';

export default function ResetPasswordPage() {
    const insets = useSafeAreaInsets();
    const { status } = useAuth();
    const params = useLocalSearchParams<{ token?: string }>();
    const token = typeof params.token === 'string' ? params.token.trim() : '';
    const webResetUrl = token
        ? `https://bmsventurelabs.com/auth/reset-password?token=${encodeURIComponent(token)}`
        : 'https://bmsventurelabs.com/auth/reset-password';

    useEffect(() => {
        void Linking.openURL(webResetUrl);
    }, [webResetUrl]);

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
            <View className="px-5 pt-3">
                <Pressable className="self-start" onPress={() => void Linking.openURL('https://bmsventurelabs.com')}>
                    <Text className="font-sans text-sm font-semibold text-muted">‹ Back To Home</Text>
                </Pressable>
            </View>

            <View className="flex-1 justify-center px-5 py-8">
                <Card className="mx-auto w-full max-w-[360px] border border-border/80 bg-surface p-6 shadow-[0_18px_40px_rgba(17,24,39,0.12)]">
                    <Card.Body className="p-6">
                        <View className="items-center">
                            <View className="mb-5 size-14 items-center justify-center bg-black">
                                <View className="items-center">
                                    <View className="h-3 w-4 rounded-t-full border-2 border-b-0 border-white" />
                                    <View className="-mt-px h-3.5 w-6 rounded-sm border-2 border-white" />
                                </View>
                            </View>
                            <Card.Title className="text-center text-3xl font-display font-extrabold text-black capitalize tracking-tight">
                                Reset Password
                            </Card.Title>
                            <Card.Description className="mt-2 text-sm text-muted">Redirecting you to secure web reset...</Card.Description>
                        </View>

                        <View className="mt-6">
                            <Button variant="primary" className="h-12" onPress={() => void Linking.openURL(webResetUrl)}>
                                <Button.Label className="font-heading text-lg font-semibold">Continue on Web</Button.Label>
                            </Button>
                            <Button variant="ghost" className="mt-3" onPress={() => router.replace('/login')}>
                                <Button.Label>Back to login</Button.Label>
                            </Button>
                        </View>
                    </Card.Body>
                </Card>
            </View>
            <StatusBar style="auto" />
        </View>
    );
}
