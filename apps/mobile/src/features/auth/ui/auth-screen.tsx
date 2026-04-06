import { useState } from 'react';
import { View, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from 'heroui-native';
import { useAuth } from '../model/use-auth';
import { LoginForm } from './login-form';
import { RegisterForm } from './register-form';

type AuthMode = 'login' | 'register';

export function AuthScreen() {
    const insets = useSafeAreaInsets();
    const { status, user, tenantContext, logout } = useAuth();
    const [mode, setMode] = useState<AuthMode>('login');

    if (status === 'loading') {
        return (
            <View className="flex-1 items-center justify-center bg-background">
                <Text className="font-sans text-xs uppercase tracking-[2px] text-muted">Restoring session...</Text>
            </View>
        );
    }

    if (status === 'authenticated' && user) {
        return (
            <View className="flex-1 bg-background" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
                <View className="flex-1 justify-center px-5 py-8">
                    <View className="mx-auto w-full max-w-md border border-border bg-surface p-6">
                        <Text className="font-heading text-3xl text-foreground">Welcome back</Text>
                        <Text className="mt-2 text-sm text-muted">Signed in as {user.email}</Text>
                        {tenantContext ? (
                            <Text className="mt-1 text-xs uppercase tracking-[2px] text-muted">
                                Active tenant: {tenantContext.name} ({tenantContext.role})
                            </Text>
                        ) : null}
                        <View className="mt-6">
                            <Button variant="primary" onPress={() => void logout()}>
                                <Button.Label>Sign out</Button.Label>
                            </Button>
                        </View>
                    </View>
                </View>
            </View>
        );
    }

    return (
        <View className="flex-1 bg-background" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
            <View className="flex-1 justify-center px-5 py-8">
                <View className="mx-auto w-full max-w-md border border-border bg-surface p-6">
                    <Text className="font-heading text-3xl text-foreground">
                        {mode === 'login' ? 'Sign in' : 'Create account'}
                    </Text>
                    <Text className="mt-2 text-xs uppercase tracking-[2px] text-muted">BMS control portal</Text>

                    <View className="mt-6">
                        {mode === 'login' ? (
                            <LoginForm onSwitch={() => setMode('register')} />
                        ) : (
                            <RegisterForm onSwitch={() => setMode('login')} />
                        )}
                    </View>
                </View>
            </View>
        </View>
    );
}
