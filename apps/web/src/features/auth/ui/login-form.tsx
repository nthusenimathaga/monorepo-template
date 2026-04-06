import { useState } from 'react';
import { Button, FieldError, Input, Label, TextField } from '@heroui/react';
import { ApiError, hasAuthFormErrors, normalizeLoginInput, validateLoginForm } from '@neon-monorepo/api-client';
import { useAuth } from '../model/use-auth';

export function LoginForm({ onSwitch }: { onSwitch: () => void }) {
    const { login } = useAuth();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [touched, setTouched] = useState({ email: false, password: false });

    const validationErrors = validateLoginForm({ email, password });
    const showEmailError = touched.email && validationErrors.email;
    const showPasswordError = touched.password && validationErrors.password;

    const submit = async () => {
        setTouched({ email: true, password: true });
        setError(null);

        if (hasAuthFormErrors(validationErrors)) {
            return;
        }

        setSubmitting(true);

        try {
            await login(normalizeLoginInput({ email, password }));
        } catch (err) {
            if (err instanceof ApiError) {
                setError(err.message);
            } else {
                setError('Unable to sign in right now.');
            }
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
                <Input
                    className="h-11"
                    type="password"
                    placeholder="••••••••"
                    value={password}
                    autoComplete="current-password"
                    onBlur={() => setTouched((current) => ({ ...current, password: true }))}
                    onChange={(event) => {
                        setPassword(event.target.value);
                        setError(null);
                    }}
                    required
                />
                {showPasswordError ? <FieldError>{validationErrors.password}</FieldError> : null}
            </TextField>

            {error ? <FieldError>{error}</FieldError> : null}

            <div className="space-y-3 pt-2">
                <Button variant="primary" isDisabled={submitting} className="w-full" onPress={() => void submit()}>
                    {submitting ? 'Signing in...' : 'Sign in'}
                </Button>
                <Button type="button" variant="ghost" className="w-full" onPress={onSwitch}>
                    Need an account? Register
                </Button>
            </div>
        </form>
    );
}
