import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { Alert, Button, FieldError, Input, Label, TextField } from 'heroui-native';
import {
    MIN_REGISTER_PASSWORD_LENGTH,
    normalizeResetPasswordInput,
    validateResetPasswordForm,
} from '../../../lib/api/auth/validation';
import { getApiErrorMessage, logApiError } from '../../../lib/api/core/errors';
import { apiClient } from '../../../lib/api/core/client';

export function ResetPasswordForm({ initialToken, onBackToLogin }: { initialToken?: string; onBackToLogin: () => void }) {
    const [token, setToken] = useState(initialToken || '');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [touched, setTouched] = useState({ token: false, password: false, confirmPassword: false });
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState<string | null>(null);

    const validationErrors = useMemo(
        () => validateResetPasswordForm({ token, password, confirmPassword }),
        [token, password, confirmPassword],
    );

    const submit = async () => {
        setTouched({ token: true, password: true, confirmPassword: true });
        setError(null);
        setSuccess(null);

        if (validationErrors.token || validationErrors.password || validationErrors.confirmPassword) {
            return;
        }

        setSubmitting(true);

        try {
            const result = await apiClient.resetPassword(normalizeResetPasswordInput({ token, password, confirmPassword }));
            setSuccess(result.message);
            setPassword('');
            setConfirmPassword('');
        } catch (err) {
            logApiError('auth.reset-password', err);
            setError(getApiErrorMessage(err, 'Unable to reset password right now.'));
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <View className="gap-4">
            <TextField isRequired isInvalid={Boolean(touched.token && validationErrors.token)}>
                <Label className="font-sans text-xs uppercase tracking-[2px] text-muted">Reset token</Label>
                <Input
                    value={token}
                    onBlur={() => setTouched((current) => ({ ...current, token: true }))}
                    onChangeText={(value) => {
                        setToken(value);
                        setError(null);
                    }}
                    className="h-11"
                    placeholder="Paste token from email"
                />
                {touched.token && validationErrors.token ? <FieldError>{validationErrors.token}</FieldError> : null}
            </TextField>

            <TextField isRequired isInvalid={Boolean(touched.password && validationErrors.password)}>
                <Label className="font-sans text-xs uppercase tracking-[2px] text-muted">New password</Label>
                <Input
                    secureTextEntry
                    value={password}
                    autoComplete="password-new"
                    onBlur={() => setTouched((current) => ({ ...current, password: true }))}
                    onChangeText={(value) => {
                        setPassword(value);
                        setError(null);
                    }}
                    className="h-11"
                    placeholder={`Minimum ${MIN_REGISTER_PASSWORD_LENGTH} characters`}
                />
                {touched.password && validationErrors.password ? <FieldError>{validationErrors.password}</FieldError> : null}
            </TextField>

            <TextField isRequired isInvalid={Boolean(touched.confirmPassword && validationErrors.confirmPassword)}>
                <Label className="font-sans text-xs uppercase tracking-[2px] text-muted">Confirm password</Label>
                <Input
                    secureTextEntry
                    value={confirmPassword}
                    autoComplete="password-new"
                    onBlur={() => setTouched((current) => ({ ...current, confirmPassword: true }))}
                    onChangeText={(value) => {
                        setConfirmPassword(value);
                        setError(null);
                    }}
                    className="h-11"
                    placeholder="Re-enter your password"
                />
                {touched.confirmPassword && validationErrors.confirmPassword ? (
                    <FieldError>{validationErrors.confirmPassword}</FieldError>
                ) : null}
            </TextField>

            {error ? (
                <Alert status="danger">
                    <Alert.Content>
                        <Alert.Title>Reset failed</Alert.Title>
                        <Alert.Description>{error}</Alert.Description>
                    </Alert.Content>
                </Alert>
            ) : null}

            {success ? (
                <Alert status="success">
                    <Alert.Content>
                        <Alert.Title>Password updated</Alert.Title>
                        <Alert.Description>{success}</Alert.Description>
                    </Alert.Content>
                </Alert>
            ) : null}

            <Button variant="primary" onPress={() => void submit()} isDisabled={submitting}>
                <Button.Label>{submitting ? 'Resetting...' : 'Reset password'}</Button.Label>
            </Button>

            <Button variant="ghost" onPress={onBackToLogin}>
                <Button.Label>Back to login</Button.Label>
            </Button>
        </View>
    );
}
