import { createFileRoute } from '@tanstack/react-router';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';
import { AuthedRoute } from '#/features/auth';
import { SettingsPage } from '#/features/settings/ui/settings-page';

export const Route = createFileRoute('/settings/')({ component: SettingsRoute });

function SettingsRoute() {
    return (
        <AuthedRoute perm="tenant:settings:read">
            <DashboardLayout>
                <SettingsPage />
            </DashboardLayout>
        </AuthedRoute>
    );
}
