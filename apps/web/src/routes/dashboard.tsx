import { createFileRoute } from '@tanstack/react-router';
import { AuthedRoute } from '#/features/auth';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';

export const Route = createFileRoute('/dashboard')({ component: DashboardPage });

function DashboardPage() {
    return (
        <AuthedRoute>
            <DashboardLayout>
                <div />
            </DashboardLayout>
        </AuthedRoute>
    );
}
