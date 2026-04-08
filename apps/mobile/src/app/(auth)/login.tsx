import { Redirect, router } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Linking } from 'react-native';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LoginForm, useAuth } from '../../features/auth';

export default function LoginPage() {
    const insets = useSafeAreaInsets();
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

    return (
        <View className="flex-1 bg-background" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
            <View className="flex-1 px-5 py-8">
                <View className="mx-auto w-full max-w-[420px] flex-1 justify-center">
                    <View className="mb-8">
                        <View className="flex-row items-start gap-3">
                            <View className="size-12 items-center justify-center rounded-xl bg-black">
                                <View className="items-center">
                                    <View className="h-2.5 w-3.5 rounded-t-full border-2 border-b-0 border-white" />
                                    <View className="-mt-px h-3 w-5.5 rounded-sm border-2 border-white" />
                                </View>
                            </View>
                            <View className="flex-1">
                                <Text className="font-display text-3xl font-extrabold capitalize tracking-tight text-foreground">Client Portal</Text>
                                <Text className="mt-1 font-sans text-sm text-muted">Sign in to access your dashboard</Text>
                            </View>
                        </View>

                        <View className="mt-7">
                            <LoginForm
                                onSwitch={() => void Linking.openURL('https://bmsventurelabs.com/contact')}
                                onForgotPassword={() => router.replace('/forgot-password')}
                            />
                        </View>
                    </View>
                </View>
            </View>
            <StatusBar style="auto" />
        </View>
    );
}