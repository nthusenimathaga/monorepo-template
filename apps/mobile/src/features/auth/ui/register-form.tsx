import { useState } from 'react';
import { Text, View } from 'react-native';
import { Alert, Button, Checkbox, FieldError, Input, Label, TextField } from 'heroui-native';
import { getApiErrorMessage, logApiError } from '../../../lib/api/core/errors';
import {
    MIN_REGISTER_PASSWORD_LENGTH,
    hasAuthFormErrors,
    normalizeRegisterInput,
    validateRegisterForm,
} from '../../../lib/api/auth/validation';
import { useAuth } from '../model/use-auth';

export function RegisterForm() {
    const { register } = useAuth();
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [agreedToTerms, setAgreedToTerms] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [touched, setTouched] = useState({ name: false, email: false, password: false, terms: false });

    const validationErrors = validateRegisterForm({ name, email, password, agreedToTerms });
    const showNameError = touched.name && validationErrors.name;
    const showEmailError = touched.email && validationErrors.email;
    const showPasswordError = touched.password && validationErrors.password;
    const showTermsError = touched.terms && validationErrors.terms;

    const submit = async () => {
        setError(null);
        setTouched({ name: true, email: true, password: true, terms: true });

        if (hasAuthFormErrors(validationErrors)) {
            return;
        }

        setSubmitting(true);

        try {
            await register(normalizeRegisterInput({ name, email, password, agreedToTerms }));
        } catch (err) {
            logApiError('auth.register', err);
            setError(getApiErrorMessage(err, 'Unable to create account right now.'));
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <View className="gap-4">
            <TextField isInvalid={Boolean(showNameError)}>
                <Label className="font-sans text-xs uppercase tracking-[2px] text-muted">Name</Label>
                <Input
                    value={name}
                    autoComplete="name"
                    maxLength={80}
                    onBlur={() => setTouched((current) => ({ ...current, name: true }))}
                    onChangeText={(value) => {
                        setName(value);
                        setError(null);
                    }}
                    className="h-11"
                    placeholder="Jane Doe"
                />
                {showNameError ? <FieldError>{validationErrors.name}</FieldError> : null}
            </TextField>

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
                    autoComplete="password-new"
                    onBlur={() => setTouched((current) => ({ ...current, password: true }))}
                    onChangeText={(value) => {
                        setPassword(value);
                        setError(null);
                    }}
                    className="h-11"
                    placeholder={`Minimum ${MIN_REGISTER_PASSWORD_LENGTH} characters`}
                />
                {showPasswordError ? <FieldError>{validationErrors.password}</FieldError> : null}
            </TextField>

            <View className="my-2 flex-row items-start gap-3">
                <Checkbox
                    isSelected={agreedToTerms}
                    isInvalid={Boolean(showTermsError)}
                    onSelectedChange={(isSelected) => {
                        setAgreedToTerms(isSelected);
                        setTouched((current) => ({ ...current, terms: true }));
                        setError(null);
                    }}
                    className="mt-0.5"
                >
                    <Checkbox.Indicator />
                </Checkbox>
                <View className="flex-1 gap-1">
                    <Text className="font-sans text-sm text-foreground">I agree to the terms and conditions</Text>
                    {showTermsError ? <FieldError>{validationErrors.terms}</FieldError> : null}
                </View>
            </View>

            {error ? (
                <Alert status="danger">
                    <Alert.Content>
                        <Alert.Title>Registration failed</Alert.Title>
                        <Alert.Description>{error}</Alert.Description>
                    </Alert.Content>
                </Alert>
            ) : null}

            <Button variant="primary" onPress={() => void submit()} isDisabled={submitting}>
                <Button.Label>{submitting ? 'Creating account...' : 'Create account'}</Button.Label>
            </Button>
        </View>
    );
}
