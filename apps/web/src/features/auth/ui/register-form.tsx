import { useState } from 'react';
import { Button } from '@heroui/react';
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
            <label className="flex flex-col gap-2 text-sm uppercase tracking-[0.12em] text-muted">
                Name
                <input
                    className="h-11 border border-border bg-field-background px-3 font-sans text-base text-field-foreground outline-none ring-0 focus:border-accent"
                    type="text"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                />
            </label>

            <label className="flex flex-col gap-2 text-sm uppercase tracking-[0.12em] text-muted">
                Email
                <input
                    className="h-11 border border-border bg-field-background px-3 font-sans text-base text-field-foreground outline-none ring-0 focus:border-accent"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                />
            </label>

            <label className="flex flex-col gap-2 text-sm uppercase tracking-[0.12em] text-muted">
                Password
                <input
                    className="h-11 border border-border bg-field-background px-3 font-sans text-base text-field-foreground outline-none ring-0 focus:border-accent"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    minLength={8}
                    required
                />
            </label>

            {error ? <p className="text-sm text-danger">{error}</p> : null}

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
