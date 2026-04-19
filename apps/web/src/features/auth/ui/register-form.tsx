import { useState } from 'react';
import { Button, Checkbox, Description, FieldError, Input, Label, TextField } from '@heroui/react';
import { Eye, EyeOff } from 'lucide-react';
import { getApiErrorMessage, logApiError } from '#/lib/api/core/errors';
import {
    MIN_REGISTER_PASSWORD_LENGTH,
    hasAuthFormErrors,
    normalizeRegisterInput,
    validateRegisterForm,
} from '#/lib/api/auth/validation';
import { useAuth } from '../model/use-auth';
import { ThemedAlert } from './themed-alert';

export function RegisterForm({ registrationCode }: { registrationCode?: string }) {
    const { register } = useAuth();
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [isPasswordVisible, setIsPasswordVisible] = useState(false);
    const [agreedToTerms, setAgreedToTerms] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [touched, setTouched] = useState({ name: false, email: false, password: false, terms: false });
    const hasRegistrationCode = Boolean(registrationCode?.trim());

    const validationErrors = validateRegisterForm({ name, email, password, agreedToTerms });
    const showNameError = touched.name && validationErrors.name;
    const showEmailError = touched.email && validationErrors.email;
    const showPasswordError = touched.password && validationErrors.password;
    const showTermsError = touched.terms && validationErrors.terms;

    const submit = async () => {
        setTouched({ name: true, email: true, password: true, terms: true });
        setError(null);

        if (hasAuthFormErrors(validationErrors)) {
            return;
        }

        if (!hasRegistrationCode) {
            setError('Registration is invitation-only. Open the register link with a valid code.');
            return;
        }

        setSubmitting(true);

        try {
            await register(normalizeRegisterInput({ name, email, password, agreedToTerms }, registrationCode));
        } catch (err) {
            logApiError('auth.register', err);
            setError(getApiErrorMessage(err, 'Unable to create account right now.'));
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
            {!hasRegistrationCode ? (
                <ThemedAlert
                    status="warning"
                    title="Invite code required"
                    description="This registration page only works when opened with a valid invite code in the URL."
                />
            ) : null}

            <TextField variant="secondary" isInvalid={Boolean(showNameError)}>
                <Label className="text-sm uppercase tracking-[0.12em] text-muted">Name</Label>
                <Input
                    className="h-11"
                    type="text"
                    placeholder="Jane Doe"
                    value={name}
                    autoComplete="name"
                    maxLength={80}
                    onBlur={() => setTouched((current) => ({ ...current, name: true }))}
                    onChange={(event) => {
                        setName(event.target.value);
                        setError(null);
                    }}
                />
                {showNameError ? <FieldError>{validationErrors.name}</FieldError> : null}
            </TextField>

            <TextField isRequired variant="secondary" isInvalid={Boolean(showEmailError)}>
                <Label className="text-sm uppercase tracking-[0.12em] text-muted">Email</Label>
                <Input
                    className="h-11"
                    type="email"
                    placeholder="you@company.com"
                    value={email}
                    autoComplete="email"
                    onBlur={() => setTouched((current) => ({ ...current, email: true }))}
                    onChange={(event) => {
                        setEmail(event.target.value);
                        setError(null);
                    }}
                    required
                />
                {showEmailError ? <FieldError>{validationErrors.email}</FieldError> : null}
            </TextField>

            <TextField isRequired variant="secondary" isInvalid={Boolean(showPasswordError)}>
                <Label className="text-sm uppercase tracking-[0.12em] text-muted">Password</Label>
                <div className="relative">
                    <Input
                        className="h-11 pe-10"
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
                {showPasswordError ? <FieldError>{validationErrors.password}</FieldError> : null}
            </TextField>

            <Checkbox
                id="register-terms"
                name="terms"
                variant="secondary"
                className="mt-1 items-start"
                isSelected={agreedToTerms}
                isInvalid={Boolean(showTermsError)}
                onChange={(isSelected) => {
                    setAgreedToTerms(isSelected);
                    setTouched((current) => ({ ...current, terms: true }));
                    setError(null);
                }}
            >
                <Checkbox.Control className="mt-0.5">
                    <Checkbox.Indicator />
                </Checkbox.Control>
                <Checkbox.Content className="gap-1">
                    <Label className="text-sm text-foreground">I agree to the terms and conditions</Label>
                    {showTermsError ? <Description className="text-sm text-danger">{validationErrors.terms}</Description> : null}
                </Checkbox.Content>
            </Checkbox>

            {error ? <ThemedAlert status="danger" title="Registration failed" description={error} /> : null}

            <div className="pt-2">
                <Button
                    variant="primary"
                    isDisabled={submitting || !hasRegistrationCode}
                    className="w-full"
                    onPress={() => void submit()}
                >
                    {submitting ? 'Creating account...' : 'Create account'}
                </Button>
            </div>
        </form>
    );
}
