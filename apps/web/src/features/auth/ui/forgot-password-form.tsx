import { useState } from 'react';
import { Alert, Button, FieldError, Input, Label, TextField } from '@heroui/react';
import { normalizeForgotPasswordInput, validateForgotPasswordForm } from '#/lib/api/auth/validation';
import { getApiErrorMessage, logApiError } from '#/lib/api/core/errors';
import { apiClient } from '#/lib/api/core/client';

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
                <Label className="text-sm uppercase tracking-[0.12em] text-muted">Email</Label>
                <Input
                    className="h-11"
                    type="email"
                    placeholder="you@company.com"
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

            {error ? (
                <Alert status="danger">
                    <Alert.Content>
                        <Alert.Title>Request failed</Alert.Title>
                        <Alert.Description>{error}</Alert.Description>
                    </Alert.Content>
                </Alert>
            ) : null}

            {success ? (
                <Alert status="success">
                    <Alert.Content>
                        <Alert.Title>Check your inbox</Alert.Title>
                        <Alert.Description>{success}</Alert.Description>
                    </Alert.Content>
                </Alert>
            ) : null}

            <div className="space-y-3 pt-2">
                <Button variant="primary" isDisabled={submitting} className="w-full" onPress={() => void submit()}>
                    {submitting ? 'Submitting...' : 'Send reset link'}
                </Button>
                <Button type="button" variant="ghost" className="w-full" onPress={onBackToLogin}>
                    Back to login
                </Button>
            </div>
        </form>
    );
}
