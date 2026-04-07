import { useState } from 'react';
import { View } from 'react-native';
import { Alert, Button, FieldError, Input, Label, TextField } from 'heroui-native';
import { validateLoginForm, hasAuthFormErrors, normalizeLoginInput } from '../../../lib/api/auth/validation';
import { getApiErrorMessage, logApiError } from '../../../lib/api/core/errors';
import { useAuth } from '../model/use-auth';

export function LoginForm({ onSwitch, onForgotPassword }: { onSwitch: () => void; onForgotPassword?: () => void }) {
    const { login } = useAuth();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [touched, setTouched] = useState({ email: false, password: false });

    const validationErrors = validateLoginForm({ email, password });
    const showEmailError = touched.email && validationErrors.email;
    const showPasswordError = touched.password && validationErrors.password;

    const submit = async () => {
        setError(null);
        setTouched({ email: true, password: true });

        if (hasAuthFormErrors(validationErrors)) {
            return;
        }

        setSubmitting(true);

        try {
            await login(normalizeLoginInput({ email, password }));
        } catch (err) {
            logApiError('auth.login', err);
            setError(getApiErrorMessage(err, 'Unable to sign in right now.'));
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <View className="gap-4">
            <TextField isRequired isInvalid={Boolean(showEmailError)}>
                <Label className="font-sans text-xs uppercase tracking-[2px] text-muted">Email</Label>
                <Input
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    keyboardType="email-address"
                    value={email}
                    onBlur={() => setTouched((current) => ({ ...current, email: true }))}
                    onChangeText={(value) => {
                        setEmail(value);
                        setError(null);
                    }}
                    className="h-11"
                    placeholder="you@company.com"
                />
                {showEmailError ? <FieldError>{validationErrors.email}</FieldError> : null}
            </TextField>

            <TextField isRequired isInvalid={Boolean(showPasswordError)}>
                <Label className="font-sans text-xs uppercase tracking-[2px] text-muted">Password</Label>
                <Input
                    secureTextEntry
                    value={password}
                    autoComplete="password"
                    onBlur={() => setTouched((current) => ({ ...current, password: true }))}
                    onChangeText={(value) => {
                        setPassword(value);
                        setError(null);
                    }}
                    className="h-11"
                    placeholder="********"
                />
                {showPasswordError ? <FieldError>{validationErrors.password}</FieldError> : null}
            </TextField>

            {error ? (
                <Alert status="danger">
                    <Alert.Content>
                        <Alert.Title>Sign in failed</Alert.Title>
                        <Alert.Description>{error}</Alert.Description>
                    </Alert.Content>
                </Alert>
            ) : null}

            <Button variant="primary" onPress={() => void submit()} isDisabled={submitting}>
                <Button.Label>{submitting ? 'Signing in...' : 'Sign in'}</Button.Label>
            </Button>

            {onForgotPassword ? (
                <Button variant="ghost" onPress={onForgotPassword}>
                    <Button.Label>Forgot password?</Button.Label>
                </Button>
            ) : null}

            <Button variant="ghost" onPress={onSwitch}>
                <Button.Label>Need an account? Register</Button.Label>
            </Button>
        </View>
    );
}
