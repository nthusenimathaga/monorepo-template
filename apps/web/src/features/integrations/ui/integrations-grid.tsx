import { Card } from '@heroui/react'
import type { IntegrationSummary } from '../model/use-integrations'
import { IntegrationCard } from './integration-card'

export function IntegrationsGrid({
    integrations,
    onManage,
}: {
    integrations: IntegrationSummary[]
    onManage: (providerId: IntegrationSummary['provider']['id']) => void
}) {
    if (integrations.length === 0) {
        return (
            <Card className="border border-border/80 bg-surface p-10 text-center">
                <p className="text-sm font-medium text-foreground">
                    No integrations set up yet
                </p>
                <p className="mt-2 text-sm text-muted">
                    Connect a service above to store its credentials and use them in your
                    automations.
                </p>
            </Card>
        )
    }

    return (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {integrations.map((integration) => (
                <IntegrationCard
                    key={integration.provider.id}
                    integration={integration}
                    onManage={() => onManage(integration.provider.id)}
                />
            ))}
        </div>
    )
}