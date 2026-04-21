import { createFileRoute } from '@tanstack/react-router';
import { AuthedRoute } from '#/features/auth';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';
import { DashboardContent } from '#/features/dashboard/ui/dashboard-content';

export const Route = createFileRoute('/dashboard')({ component: DashboardPage });

function DashboardPage() {
    return (
        <AuthedRoute>
            <DashboardLayout>
                <DashboardContent />
            </DashboardLayout>
        </AuthedRoute>
    );
}
