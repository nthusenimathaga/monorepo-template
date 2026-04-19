import { Navigate, createFileRoute } from '@tanstack/react-router';
import { useAuth } from '#/features/auth';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';

export const Route = createFileRoute('/dashboard')({ component: DashboardPage });

function DashboardPage() {
    const { status, user } = useAuth();

    if (status === 'loading') {
        return (
            <main className="grid min-h-screen place-items-center bg-background px-4 py-10">
                <p className="font-sans text-sm uppercase tracking-[0.2em] text-muted">
                    Restoring session...
                </p>
            </main>
        );
    }

    if (status !== 'authenticated' || !user) {
        return <Navigate to="/auth/login" />;
    }

    return (
        <DashboardLayout>
            <div />
        </DashboardLayout>
    );
}
