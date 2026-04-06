import { useState } from 'react';
import { View } from 'react-native';
import { Button, FieldError, Input, Label, TextField } from 'heroui-native';
import { ApiError } from '@neon-monorepo/api-client';
import { useAuth } from '../model/use-auth';

export function RegisterForm({ onSwitch }: { onSwitch: () => void }) {
    const { register } = useAuth();
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    const submit = async () => {
        setError(null);
        setSubmitting(true);

        try {
            await register({ name: name || undefined, email, password });
        } catch (err) {
            if (err instanceof ApiError) {
                setError(err.message);
            } else {
                setError('Unable to create account right now.');
            }
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <View className="gap-4">
            <TextField>
                <Label className="font-sans text-xs uppercase tracking-[2px] text-muted">Name</Label>
                <Input
                    value={name}
                    onChangeText={setName}
                    className="h-11"
                    placeholder="Jane Doe"
                />
            </TextField>

            <TextField isRequired>
                <Label className="font-sans text-xs uppercase tracking-[2px] text-muted">Email</Label>
                <Input
                    autoCapitalize="none"
                    keyboardType="email-address"
                    value={email}
                    onChangeText={setEmail}
                    className="h-11"
                    placeholder="you@company.com"
                />
            </TextField>

            <TextField isRequired>
                <Label className="font-sans text-xs uppercase tracking-[2px] text-muted">Password</Label>
                <Input
                    secureTextEntry
                    value={password}
                    onChangeText={setPassword}
                    className="h-11"
                    placeholder="Minimum 8 characters"
                />
            </TextField>

            {error ? <FieldError>{error}</FieldError> : null}

            <Button variant="primary" onPress={() => void submit()} isDisabled={submitting}>
                <Button.Label>{submitting ? 'Creating account...' : 'Create account'}</Button.Label>
            </Button>

            <Button variant="outline" onPress={onSwitch}>
                <Button.Label>Already have an account? Sign in</Button.Label>
            </Button>
        </View>
    );
}
