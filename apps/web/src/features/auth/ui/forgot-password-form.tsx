import { useState } from 'react';
import { Button, FieldError, Input, Label, TextField } from '@heroui/react';
import { normalizeForgotPasswordInput, validateForgotPasswordForm } from '#/lib/api/auth/validation';
import { getApiErrorMessage, logApiError } from '#/lib/api/core/errors';
import { apiClient } from '#/lib/api/core/client';
import { ThemedAlert } from './themed-alert';

export function ForgotPasswordForm({ onBackToLogin }: { onBackToLogin: () => void }) {
    const [email, setEmail] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [touched, setTouched] = useState({ email: false });
    const [error, setError] = useState<string | null>(null);
    const [success, setSuccess] = useState<string | null>(null);

    const validationErrors = validateForgotPasswordForm({ email });
    const showEmailError = touched.email && validationErrors.email;

    const submit = async () => {
        setTouched({ email: true });
        setError(null);
        setSuccess(null);

        if (validationErrors.email) {
            return;
        }

        setSubmitting(true);

        try {
            const result = await apiClient.forgotPassword(normalizeForgotPasswordInput({ email }));
            setSuccess(result.message);
        } catch (err) {
            logApiError('auth.forgot-password', err);
            setError(getApiErrorMessage(err, 'Unable to submit reset request right now.'));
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
            <TextField isRequired variant="secondary" isInvalid={Boolean(showEmailError)}>
                <Label className="text-base font-semibold text-foreground">Email Address</Label>
                <Input
                    className="h-12 border-border/90 bg-background"
                    type="email"
                    placeholder="Enter your email"
                    value={email}
                    autoComplete="email"
                    onBlur={() => setTouched({ email: true })}
                    onChange={(event) => {
                        setEmail(event.target.value);
                        setError(null);
                    }}
                    required
                />
                {showEmailError ? <FieldError>{validationErrors.email}</FieldError> : null}
            </TextField>

            {error ? <ThemedAlert status="danger" title="Request failed" description={error} /> : null}

            {success ? <ThemedAlert status="success" title="Check your inbox" description={success} /> : null}

            <div className="space-y-3 pt-2">
                <Button variant="primary" isDisabled={submitting} className="h-12 w-full text-base font-semibold" onPress={() => void submit()}>
                    {submitting ? 'Submitting...' : 'Send reset link'}
                </Button>
                <Button type="button" variant="ghost" className="w-full" onPress={onBackToLogin}>
                    Back to login
                </Button>
            </div>
        </form>
    );
}
