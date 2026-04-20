import { createFileRoute } from '@tanstack/react-router';
import { DashboardLayout } from '#/components/dashboard/dashboard-layout';
import { AuthedRoute } from '#/features/auth';
import { SecretsList } from '#/features/secrets/ui/secrets-list';

export const Route = createFileRoute('/secrets/')({ component: SecretsPage });

function SecretsPage() {
    return (
        <AuthedRoute perm="secrets:read">
            <DashboardLayout>
                <SecretsList />
            </DashboardLayout>
        </AuthedRoute>
    );
}
