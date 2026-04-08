import { useState } from 'react';
import { Button, Checkbox, FieldError, Input, Label, TextField } from '@heroui/react';
import { Eye, EyeOff } from 'lucide-react';
import { validateLoginForm, hasAuthFormErrors, normalizeLoginInput } from '#/lib/api/auth/validation';
import { getApiErrorMessage, logApiError } from '#/lib/api/core/errors';
import { useAuth } from '../model/use-auth';
import { ThemedAlert } from './themed-alert';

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
        setTouched({ email: true, password: true });
        setError(null);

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
                <Label className="text-base font-semibold text-foreground">Password</Label>
                <div className="relative">
                    <Input
                        className="h-12 border-border/90 bg-background pe-10"
                        type={isPasswordVisible ? 'text' : 'password'}
                        placeholder="Enter your password"
                        value={password}
                        autoComplete="current-password"
                        onBlur={() => setTouched((current) => ({ ...current, password: true }))}
                        onChange={(event) => {
                            setPassword(event.target.value);
                            setError(null);
                        }}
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

            {error ? <ThemedAlert status="danger" title="Sign in failed" description={error} /> : null}

            <div className="space-y-4 pt-1">
                <div className="flex items-center justify-between gap-3">
                    <Checkbox
                        id="remember-login"
                        name="remember-login"
                        variant="secondary"
                        isSelected={rememberMe}
                        onChange={(isSelected) => setRememberMe(isSelected)}
                    >
                        <Checkbox.Control>
                            <Checkbox.Indicator />
                        </Checkbox.Control>
                        <Checkbox.Content>
                            <Label className="text-sm text-muted">Remember me</Label>
                        </Checkbox.Content>
                    </Checkbox>
                    {onForgotPassword ? (
                        <button
                            type="button"
                            className="text-sm font-semibold text-accent hover:underline"
                            onClick={onForgotPassword}
                        >
                            Forgot Password?
                        </button>
                    ) : null}
                </div>

                <Button type="submit" variant="primary" isDisabled={submitting} className="h-12 w-full text-xl font-semibold">
                    {submitting ? 'Signing In...' : 'Sign In'}
                </Button>

                <p className="text-center text-sm text-muted">
                    Don&apos;t have an account?{' '}
                    <button type="button" className="font-semibold text-accent hover:underline" onClick={() => onSwitch?.()}>
                        Contact Sales
                    </button>
                </p>
            </div>
        </form>
    );
}
