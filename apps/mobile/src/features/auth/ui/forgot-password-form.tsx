import { useState } from 'react';
import { View } from 'react-native';
import { Button, FieldError, Input, Label, TextField } from 'heroui-native';
import { normalizeForgotPasswordInput, validateForgotPasswordForm } from '../../../lib/api/auth/validation';
import { getApiErrorMessage, logApiError } from '../../../lib/api/core/errors';
import { apiClient } from '../../../lib/api/client';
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

    return (
        <View className="gap-4">
            <TextField isRequired isInvalid={Boolean(showEmailError)}>
                <Label className="font-sans text-base font-semibold text-foreground">Email Address</Label>
                <Input
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    keyboardType="email-address"
                    value={email}
                    onBlur={() => setTouched({ email: true })}
                    onChangeText={(value) => {
                        setEmail(value);
                        setError(null);
                    }}
                    className="h-12 border border-border text-foreground placeholder:text-muted"
                    placeholder="Enter your email"
                />
                {showEmailError ? <FieldError>{validationErrors.email}</FieldError> : null}
            </TextField>

            {error ? <ThemedAlert status="danger" title="Request failed" description={error} /> : null}

            {success ? <ThemedAlert status="success" title="Check your inbox" description={success} /> : null}

            <Button variant="primary" onPress={() => void submit()} isDisabled={submitting} className="h-12">
                <Button.Label className="font-heading text-lg font-semibold">{submitting ? 'Submitting...' : 'Send reset link'}</Button.Label>
            </Button>

            <Button variant="ghost" onPress={onBackToLogin}>
                <Button.Label>Back to login</Button.Label>
            </Button>
        </View>
    );
}
