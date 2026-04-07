import { Navigate, createFileRoute, useNavigate } from '@tanstack/react-router';
import { useAuth } from '#/features/auth';
import { AuthCard } from '#/features/auth/ui/auth-card';
import { ForgotPasswordForm } from '#/features/auth/ui/forgot-password-form';

export const Route = createFileRoute('/auth/forgot-password')({ component: ForgotPasswordPage });

function ForgotPasswordPage() {
    const { status } = useAuth();
    const navigate = useNavigate();

    if (status === 'loading') {
        return (
            <main className="page-wrap grid min-h-screen place-items-center bg-background px-4 py-10">
                <p className="font-sans text-sm uppercase tracking-[0.2em] text-muted">Restoring session...</p>
            </main>
        );
    }

    if (status === 'authenticated') {
        return <Navigate to="/dashboard" />;
    }

    return (
        <main className="page-wrap grid min-h-screen place-items-center bg-background px-4 py-10">
            <AuthCard title="Forgot password" subtitle="BMS control portal">
                <ForgotPasswordForm onBackToLogin={() => navigate({ to: '/auth/login' })} />
            </AuthCard>
        </main>
    );
}
