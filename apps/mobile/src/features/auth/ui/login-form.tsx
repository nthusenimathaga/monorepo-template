import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button, Checkbox, FieldError, Input, Label, TextField } from 'heroui-native';
import { withUniwind } from 'uniwind';
import { validateLoginForm, hasAuthFormErrors, normalizeLoginInput } from '../../../lib/api/auth/validation';
import { getApiErrorMessage, logApiError } from '../../../lib/api/core/errors';
import { useAuth } from '../model/use-auth';
import { ThemedAlert } from './themed-alert';

const StyledIonicons = withUniwind(Ionicons);

export function LoginForm({ onSwitch, onForgotPassword }: { onSwitch?: () => void; onForgotPassword?: () => void }) {
    const { login } = useAuth();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [isPasswordVisible, setIsPasswordVisible] = useState(false);
    const [rememberMe, setRememberMe] = useState(false);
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
                <Label className="font-sans text-base font-semibold text-foreground">Email Address</Label>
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
                    className="h-12 border border-border text-foreground placeholder:text-muted"
                    placeholder="Enter your email"
                />
                {showEmailError ? <FieldError>{validationErrors.email}</FieldError> : null}
            </TextField>

            <TextField isRequired isInvalid={Boolean(showPasswordError)}>
                <Label className="font-sans text-base font-semibold text-foreground">Password</Label>
                <View className="w-full flex-row items-center">
                    <Input
                        secureTextEntry={!isPasswordVisible}
                        value={password}
                        autoComplete="password"
                        onBlur={() => setTouched((current) => ({ ...current, password: true }))}
                        onChangeText={(value) => {
                            setPassword(value);
                            setError(null);
                        }}
                        className="h-12 flex-1 border border-border pr-10 text-foreground placeholder:text-muted"
                        placeholder="Enter your password"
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
                {showPasswordError ? <FieldError>{validationErrors.password}</FieldError> : null}
            </TextField>

            {error ? <ThemedAlert status="danger" title="Sign in failed" description={error} /> : null}

            <View className="flex-row items-center justify-between gap-3">
                <View className="flex-row items-center gap-2">
                    <Checkbox isSelected={rememberMe} onSelectedChange={(isSelected) => setRememberMe(isSelected)}>
                        <Checkbox.Indicator />
                    </Checkbox>
                    <Text className="font-sans text-sm text-muted">Remember me</Text>
                </View>
                {onForgotPassword ? (
                    <Pressable onPress={onForgotPassword}>
                        <Text className="font-sans text-sm font-semibold text-accent">Forgot Password?</Text>
                    </Pressable>
                ) : null}
            </View>

            <Button variant="primary" onPress={() => void submit()} isDisabled={submitting} className="h-12">
                <Button.Label className="font-heading text-xl font-semibold">
                    {submitting ? 'Signing In...' : 'Sign In'}
                </Button.Label>
            </Button>

            <Text className="pt-2 text-center font-sans text-sm text-muted">
                Don&apos;t have an account?{' '}
                <Text className="font-semibold text-accent" onPress={() => onSwitch?.()}>
                    Contact admin
                </Text>
            </Text>
        </View>
    );
}
