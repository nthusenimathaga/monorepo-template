import { useState } from 'react';
import { Button, FieldError, Input, Label, TextField } from '@heroui/react';
import { ApiError } from '@neon-monorepo/api-client';
import { useAuth } from '../model/use-auth';

export function LoginForm({ onSwitch }: { onSwitch: () => void }) {
    const { login } = useAuth();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setSubmitting(true);
        setError(null);

        try {
            await login({ email, password });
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

    return (
        <form className="space-y-5" onSubmit={handleSubmit}>
            <TextField isRequired>
                <Label className="text-sm uppercase tracking-[0.12em] text-muted">Email</Label>
                <Input
                    className="h-11"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                />
            </TextField>

            <TextField isRequired>
                <Label className="text-sm uppercase tracking-[0.12em] text-muted">Password</Label>
                <Input
                    className="h-11"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                />
            </TextField>

            {error ? <FieldError>{error}</FieldError> : null}

            <div className="space-y-3 pt-2">
                <Button type="submit" variant="primary" isDisabled={submitting} className="w-full">
                    {submitting ? 'Signing in...' : 'Sign in'}
                </Button>
                <Button type="button" variant="outline" className="w-full" onPress={onSwitch}>
                    Need an account? Register
                </Button>
            </div>
        </form>
    );
}
