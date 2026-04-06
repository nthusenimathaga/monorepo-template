import { useState } from 'react';
import { View, Text, TextInput } from 'react-native';
import { Button } from 'heroui-native';
import { ApiError } from '@neon-monorepo/api-client';
import { useAuth } from '../model/use-auth';

export function LoginForm({ onSwitch }: { onSwitch: () => void }) {
    const { login } = useAuth();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    const submit = async () => {
        setError(null);
        setSubmitting(true);

        try {
            await login({ email, password });
        } catch (err) {
            if (err instanceof ApiError) {
                setError(err.message);
            } else {
                setError('Unable to sign in right now.');
            }
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <View className="gap-4">
            <View className="gap-1">
                <Text className="font-sans text-xs uppercase tracking-[2px] text-muted">Email</Text>
                <TextInput
                    autoCapitalize="none"
                    keyboardType="email-address"
                    value={email}
                    onChangeText={setEmail}
                    className="h-11 border border-border bg-field-background px-3 text-field-foreground"
                    placeholder="you@company.com"
                    placeholderTextColor="rgb(146 146 146)"
                />
            </View>

            <View className="gap-1">
                <Text className="font-sans text-xs uppercase tracking-[2px] text-muted">Password</Text>
                <TextInput
                    secureTextEntry
                    value={password}
                    onChangeText={setPassword}
                    className="h-11 border border-border bg-field-background px-3 text-field-foreground"
                    placeholder="********"
                    placeholderTextColor="rgb(146 146 146)"
                />
            </View>

            {error ? <Text className="text-sm text-danger">{error}</Text> : null}

            <Button variant="primary" onPress={() => void submit()} isDisabled={submitting}>
                <Button.Label>{submitting ? 'Signing in...' : 'Sign in'}</Button.Label>
            </Button>

            <Button variant="outline" onPress={onSwitch}>
                <Button.Label>Need an account? Register</Button.Label>
            </Button>
        </View>
    );
}
