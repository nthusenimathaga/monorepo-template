import { useState } from 'react';
import { Button } from '@heroui/react';
import { useAuth } from '../model/use-auth';
import { AuthCard } from './auth-card';
import { LoginForm } from './login-form';
import { RegisterForm } from './register-form';

type AuthMode = 'login' | 'register';

export function AuthScreen() {
    const { status, user, tenantContext, logout } = useAuth();
    const [mode, setMode] = useState<AuthMode>('login');

    if (status === 'loading') {
        return (
            <main className="page-wrap grid min-h-screen place-items-center bg-[radial-gradient(circle_at_20%_20%,oklch(84%_0.07_55),transparent_45%),radial-gradient(circle_at_80%_0%,oklch(78%_0.09_30),transparent_35%),linear-gradient(180deg,oklch(98%_0.01_60),oklch(95%_0.015_45))] px-4 py-10">
                <p className="font-sans text-sm uppercase tracking-[0.2em] text-muted">Restoring session...</p>
            </main>
        );
    }

    if (status === 'authenticated' && user) {
        return (
            <main className="page-wrap grid min-h-screen place-items-center bg-[radial-gradient(circle_at_20%_20%,oklch(84%_0.07_55),transparent_45%),radial-gradient(circle_at_80%_0%,oklch(78%_0.09_30),transparent_35%),linear-gradient(180deg,oklch(98%_0.01_60),oklch(95%_0.015_45))] px-4 py-10">
                <AuthCard title="Welcome back" subtitle="Authenticated session active">
                    <div className="space-y-5">
                        <p className="text-sm leading-7 text-foreground">
                            Signed in as <strong>{user.email}</strong>
                        </p>
                        {tenantContext ? (
                            <p className="text-xs uppercase tracking-[0.14em] text-muted">
                                Active tenant: {tenantContext.name} ({tenantContext.role})
                            </p>
                        ) : null}
                        <Button variant="primary" className="w-full" onPress={() => void logout()}>
                            Sign out
                        </Button>
                    </div>
                </AuthCard>
            </main>
        );
    }

    return (
        <main className="page-wrap grid min-h-screen place-items-center bg-[radial-gradient(circle_at_20%_20%,oklch(84%_0.07_55),transparent_45%),radial-gradient(circle_at_80%_0%,oklch(78%_0.09_30),transparent_35%),linear-gradient(180deg,oklch(98%_0.01_60),oklch(95%_0.015_45))] px-4 py-10">
            <AuthCard title={mode === 'login' ? 'Sign in' : 'Create account'} subtitle="BMS control portal">
                {mode === 'login' ? (
                    <LoginForm onSwitch={() => setMode('register')} />
                ) : (
                    <RegisterForm onSwitch={() => setMode('login')} />
                )}
            </AuthCard>
        </main>
    );
}
