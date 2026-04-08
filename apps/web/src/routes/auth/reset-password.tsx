import { MoveLeft } from 'lucide-react';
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
    const normalizedToken = token.trim();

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
        <main className="page-wrap min-h-screen bg-background px-4 py-6 sm:px-8 sm:py-8">
            <div className="mx-auto flex w-full max-w-7xl items-start">
                <a
                    href="https://bmsventurelabs.com"
                    className="inline-flex items-center gap-2 text-sm font-semibold text-muted hover:text-foreground"
                >
                    <MoveLeft size={16} />
                    <span>Back To Home</span>
                </a>
            </div>

            <div className="grid min-h-[calc(100vh-5rem)] place-items-center py-8">
                <AuthCard title="Reset Password" subtitle="Set a new password for your account">
                    <ResetPasswordForm token={normalizedToken} onBackToLogin={() => navigate({ to: '/auth/login' })} />
                </AuthCard>
            </div>
        </main>
    );
}
