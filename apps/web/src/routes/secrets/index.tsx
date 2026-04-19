import { Navigate, createFileRoute } from '@tanstack/react-router';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';
import { useAuth } from '#/features/auth';
import { SecretsList } from '#/features/secrets/ui/secrets-list';

export const Route = createFileRoute('/secrets/')({ component: SecretsPage });

function SecretsPage() {
    const { status, user } = useAuth();

    if (status === 'loading') {
        return (
            <main className="page-wrap grid min-h-screen place-items-center bg-background px-4 py-10">
                <p className="font-sans text-sm uppercase tracking-[0.2em] text-muted">Restoring session...</p>
            </main>
        );
    }

    if (status !== 'authenticated' || !user) {
        return <Navigate to="/auth/login" />;
    }

    return (
        <DashboardLayout>
            <SecretsList />
        </DashboardLayout>
    );
}
