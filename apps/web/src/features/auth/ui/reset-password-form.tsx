import { useMemo, useState } from 'react';
import { Alert, Button, FieldError, Input, Label, TextField } from '@heroui/react';
import {
    normalizeResetPasswordInput,
    validateResetPasswordForm,
    MIN_REGISTER_PASSWORD_LENGTH,
} from '#/lib/api/auth/validation';
import { getApiErrorMessage, logApiError } from '#/lib/api/core/errors';
import { apiClient } from '#/lib/api/core/client';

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

    const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void submit();
    };

    return (
        <form className="space-y-5" onSubmit={handleSubmit}>
            <TextField isRequired variant="secondary" isInvalid={Boolean(touched.token && validationErrors.token)}>
                <Label className="text-sm uppercase tracking-[0.12em] text-muted">Reset token</Label>
                <Input
                    className="h-11"
                    type="text"
                    placeholder="Paste token from email"
                    value={token}
                    onBlur={() => setTouched((current) => ({ ...current, token: true }))}
                    onChange={(event) => {
                        setToken(event.target.value);
                        setError(null);
                    }}
                    required
                />
                {touched.token && validationErrors.token ? <FieldError>{validationErrors.token}</FieldError> : null}
            </TextField>

            <TextField isRequired variant="secondary" isInvalid={Boolean(touched.password && validationErrors.password)}>
                <Label className="text-sm uppercase tracking-[0.12em] text-muted">New password</Label>
                <Input
                    className="h-11"
                    type="password"
                    placeholder={`Minimum ${MIN_REGISTER_PASSWORD_LENGTH} characters`}
                    value={password}
                    autoComplete="new-password"
                    onBlur={() => setTouched((current) => ({ ...current, password: true }))}
                    onChange={(event) => {
                        setPassword(event.target.value);
                        setError(null);
                    }}
                    minLength={MIN_REGISTER_PASSWORD_LENGTH}
                    required
                />
                {touched.password && validationErrors.password ? <FieldError>{validationErrors.password}</FieldError> : null}
            </TextField>

            <TextField
                isRequired
                variant="secondary"
                isInvalid={Boolean(touched.confirmPassword && validationErrors.confirmPassword)}
            >
                <Label className="text-sm uppercase tracking-[0.12em] text-muted">Confirm password</Label>
                <Input
                    className="h-11"
                    type="password"
                    placeholder="Re-enter your password"
                    value={confirmPassword}
                    autoComplete="new-password"
                    onBlur={() => setTouched((current) => ({ ...current, confirmPassword: true }))}
                    onChange={(event) => {
                        setConfirmPassword(event.target.value);
                        setError(null);
                    }}
                    required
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

            <div className="space-y-3 pt-2">
                <Button variant="primary" isDisabled={submitting} className="w-full" onPress={() => void submit()}>
                    {submitting ? 'Resetting...' : 'Reset password'}
                </Button>
                <Button type="button" variant="ghost" className="w-full" onPress={onBackToLogin}>
                    Back to login
                </Button>
            </div>
        </form>
    );
}
