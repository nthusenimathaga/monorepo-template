import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button, FieldError, Input, Label, TextField } from 'heroui-native';
import { withUniwind } from 'uniwind';
import {
    MIN_REGISTER_PASSWORD_LENGTH,
    normalizeResetPasswordInput,
    validateResetPasswordForm,
} from '../../../lib/api/auth/validation';
import { getApiErrorMessage, logApiError } from '../../../lib/api/core/errors';
import { apiClient } from '../../../lib/api/client';
import { ThemedAlert } from './themed-alert';

const StyledIonicons = withUniwind(Ionicons);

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

    const tokenMissing = !token.trim();

    return (
        <View className="gap-4">
            {tokenMissing ? (
                <ThemedAlert
                    status="danger"
                    title="Missing reset token"
                    description="Reset link is invalid or incomplete. Open the full link from your email."
                />
            ) : null}

            <TextField isRequired isInvalid={Boolean(touched.password && validationErrors.password)}>
                <Label className="font-sans text-base font-semibold text-foreground">New Password</Label>
                <View className="w-full flex-row items-center">
                    <Input
                        secureTextEntry={!isPasswordVisible}
                        value={password}
                        autoComplete="password-new"
                        onBlur={() => setTouched((current) => ({ ...current, password: true }))}
                        onChangeText={(value) => {
                            setPassword(value);
                            setError(null);
                        }}
                        className="h-12 flex-1 border border-border bg-background pr-10"
                        placeholder={`Minimum ${MIN_REGISTER_PASSWORD_LENGTH} characters`}
                    />
                    <Pressable
                        className="absolute right-3.5 p-1"
                        onPress={() => setIsPasswordVisible((current) => !current)}
                        accessibilityRole="button"
                        accessibilityLabel={isPasswordVisible ? 'Hide password' : 'Show password'}
                    >
                        <StyledIonicons
                            name={isPasswordVisible ? 'eye-off-outline' : 'eye-outline'}
                            size={18}
                            className="text-muted"
                        />
                    </Pressable>
                </View>
                {touched.password && validationErrors.password ? <FieldError>{validationErrors.password}</FieldError> : null}
            </TextField>

            <TextField isRequired isInvalid={Boolean(touched.confirmPassword && validationErrors.confirmPassword)}>
                <Label className="font-sans text-base font-semibold text-foreground">Confirm Password</Label>
                <View className="w-full flex-row items-center">
                    <Input
                        secureTextEntry={!isConfirmPasswordVisible}
                        value={confirmPassword}
                        autoComplete="password-new"
                        onBlur={() => setTouched((current) => ({ ...current, confirmPassword: true }))}
                        onChangeText={(value) => {
                            setConfirmPassword(value);
                            setError(null);
                        }}
                        className="h-12 flex-1 border border-border bg-background pr-10"
                        placeholder="Re-enter your password"
                    />
                    <Pressable
                        className="absolute right-3.5 p-1"
                        onPress={() => setIsConfirmPasswordVisible((current) => !current)}
                        accessibilityRole="button"
                        accessibilityLabel={isConfirmPasswordVisible ? 'Hide password' : 'Show password'}
                    >
                        <StyledIonicons
                            name={isConfirmPasswordVisible ? 'eye-off-outline' : 'eye-outline'}
                            size={18}
                            className="text-muted"
                        />
                    </Pressable>
                </View>
                {touched.confirmPassword && validationErrors.confirmPassword ? (
                    <FieldError>{validationErrors.confirmPassword}</FieldError>
                ) : null}
            </TextField>

            {error ? <ThemedAlert status="danger" title="Reset failed" description={error} /> : null}

            {success ? <ThemedAlert status="success" title="Password updated" description={success} /> : null}

            <Button variant="primary" onPress={() => void submit()} isDisabled={submitting || tokenMissing} className="h-12">
                <Button.Label className="font-heading text-lg font-semibold">{submitting ? 'Resetting...' : 'Reset password'}</Button.Label>
            </Button>

            <Button variant="ghost" onPress={onBackToLogin}>
                <Button.Label>Back to login</Button.Label>
            </Button>
        </View>
    );
}
