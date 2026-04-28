import { createFileRoute } from '@tanstack/react-router';
import { AuthedRoute } from '#/features/auth';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';
import { DashboardContent } from '#/features/dashboard/ui/dashboard-content';
import { ErrorBoundary } from '#/components/error-boundary';

export const Route = createFileRoute('/dashboard')({ component: DashboardPage });

function DashboardPage() {
    return (
        <AuthedRoute>
            <DashboardLayout>
                <ErrorBoundary>
                    <DashboardContent />
                </ErrorBoundary>
            </DashboardLayout>
        </AuthedRoute>
    );
}
