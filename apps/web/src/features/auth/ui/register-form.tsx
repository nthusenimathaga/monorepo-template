import { useState } from 'react';
import { Button, FieldError, Input, Label, TextField } from '@heroui/react';
import { ApiError } from '@neon-monorepo/api-client';
import { useAuth } from '../model/use-auth';

export function RegisterForm({ onSwitch }: { onSwitch: () => void }) {
    const { register } = useAuth();
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setSubmitting(true);
        setError(null);

        try {
            await register({ name: name || undefined, email, password });
        } catch (err) {
            if (err instanceof ApiError) {
                setError(err.message);
            } else {
                setError('Unable to create account right now.');
            }
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <form className="space-y-5" onSubmit={handleSubmit}>
            <TextField>
                <Label className="text-sm uppercase tracking-[0.12em] text-muted">Name</Label>
                <Input
                    className="h-11"
                    type="text"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                />
            </TextField>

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
                    minLength={8}
                    required
                />
            </TextField>

            {error ? <FieldError>{error}</FieldError> : null}

            <div className="space-y-3 pt-2">
                <Button type="submit" variant="primary" isDisabled={submitting} className="w-full">
                    {submitting ? 'Creating account...' : 'Create account'}
                </Button>
                <Button type="button" variant="outline" className="w-full" onPress={onSwitch}>
                    Already have an account? Sign in
                </Button>
            </div>
        </form>
    );
}
