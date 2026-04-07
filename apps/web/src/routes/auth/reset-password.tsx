import { Navigate, createFileRoute, useNavigate } from '@tanstack/react-router';
import { useAuth } from '#/features/auth';
import { AuthCard } from '#/features/auth/ui/auth-card';
import { ResetPasswordForm } from '#/features/auth/ui/reset-password-form';

export const Route = createFileRoute('/auth/reset-password')({
    validateSearch: (search: Record<string, unknown>) => ({
        token: typeof search.token === 'string' ? search.token : '',
    }),
    component: ResetPasswordPage,
});

function ResetPasswordPage() {
    const { status } = useAuth();
    const navigate = useNavigate();
    const { token } = Route.useSearch();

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
            <AuthCard title="Reset password" subtitle="BMS control portal">
                <ResetPasswordForm initialToken={token} onBackToLogin={() => navigate({ to: '/auth/login' })} />
            </AuthCard>
        </main>
    );
}
