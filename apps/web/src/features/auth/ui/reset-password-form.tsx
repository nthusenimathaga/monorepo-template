import { useMemo, useState } from 'react';
import { Button, FieldError, Input, Label, TextField } from '@heroui/react';
import { Eye, EyeOff } from 'lucide-react';
import {
    normalizeResetPasswordInput,
    validateResetPasswordForm,
    MIN_REGISTER_PASSWORD_LENGTH,
} from '#/lib/api/auth/validation';
import { getApiErrorMessage, logApiError } from '#/lib/api/core/errors';
import { apiClient } from '#/lib/api/core/client';
import { ThemedAlert } from './themed-alert';

export function ResetPasswordForm({ token, onBackToLogin }: { token: string; onBackToLogin: () => void }) {
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [isPasswordVisible, setIsPasswordVisible] = useState(false);
    const [isConfirmPasswordVisible, setIsConfirmPasswordVisible] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [touched, setTouched] = useState({ password: false, confirmPassword: false });
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState<string | null>(null);

    const validationErrors = useMemo(
        () => validateResetPasswordForm({ token, password, confirmPassword }),
        [token, password, confirmPassword],
    );

    const submit = async () => {
        setTouched({ password: true, confirmPassword: true });
        setError(null);
        setSuccess(null);

        if (validationErrors.password || validationErrors.confirmPassword) {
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

    const tokenMissing = !token.trim();

    return (
        <form className="space-y-5" onSubmit={handleSubmit}>
            {tokenMissing ? (
                <ThemedAlert
                    status="danger"
                    title="Missing reset token"
                    description="Reset link is invalid or incomplete. Open the full link from your email."
                />
            ) : null}

            <TextField isRequired variant="secondary" isInvalid={Boolean(touched.password && validationErrors.password)}>
                <Label className="text-base font-semibold text-foreground">New Password</Label>
                <div className="relative">
                    <Input
                        className="h-12 border-border/90 bg-background pe-10"
                        type={isPasswordVisible ? 'text' : 'password'}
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
                    <button
                        type="button"
                        className="absolute inset-y-0 end-3 inline-flex items-center text-muted transition-colors hover:text-foreground"
                        onClick={() => setIsPasswordVisible((current) => !current)}
                        aria-label={isPasswordVisible ? 'Hide password' : 'Show password'}
                    >
                        {isPasswordVisible ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                </div>
                {touched.password && validationErrors.password ? <FieldError>{validationErrors.password}</FieldError> : null}
            </TextField>

            <TextField
                isRequired
                variant="secondary"
                isInvalid={Boolean(touched.confirmPassword && validationErrors.confirmPassword)}
            >
                <Label className="text-base font-semibold text-foreground">Confirm Password</Label>
                <div className="relative">
                    <Input
                        className="h-12 border-border/90 bg-background pe-10"
                        type={isConfirmPasswordVisible ? 'text' : 'password'}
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
                    <button
                        type="button"
                        className="absolute inset-y-0 end-3 inline-flex items-center text-muted transition-colors hover:text-foreground"
                        onClick={() => setIsConfirmPasswordVisible((current) => !current)}
                        aria-label={isConfirmPasswordVisible ? 'Hide password' : 'Show password'}
                    >
                        {isConfirmPasswordVisible ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                </div>
                {touched.confirmPassword && validationErrors.confirmPassword ? (
                    <FieldError>{validationErrors.confirmPassword}</FieldError>
                ) : null}
            </TextField>

            {error ? <ThemedAlert status="danger" title="Reset failed" description={error} /> : null}

            {success ? <ThemedAlert status="success" title="Password updated" description={success} /> : null}

            <div className="space-y-3 pt-2">
                <Button
                    variant="primary"
                    isDisabled={submitting || tokenMissing}
                    className="h-12 w-full text-base font-semibold"
                    onPress={() => void submit()}
                >
                    {submitting ? 'Resetting...' : 'Reset password'}
                </Button>
                <Button type="button" variant="ghost" className="w-full" onPress={onBackToLogin}>
                    Back to login
                </Button>
            </div>
        </form>
    );
}
