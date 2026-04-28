import { useMemo, useState } from 'react'
import { Button, Card } from '@heroui/react'
import { Skeleton } from '#/components/skeleton'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import {
    getIntegrationProviderById,
    useIntegrations,
    type IntegrationProviderId,
} from '../model/use-integrations'
import { IntegrationModal } from './integration-modal'
import { IntegrationsGrid } from './integrations-grid'

export function IntegrationsPage() {
    const { integrations, loading, error, refetch } = useIntegrations()
    const [selectedProviderId, setSelectedProviderId] =
        useState<IntegrationProviderId | null>(null)

    const selectedIntegration = useMemo(() => {
        if (!selectedProviderId) return null
        return (
            integrations.find(
                (integration) => integration.provider.id === selectedProviderId,
            ) ?? null
        )
    }, [integrations, selectedProviderId])

    const openNewIntegration = () => {
        const firstUnconnected = integrations.find(
            (integration) => !integration.isConnected,
        )
        setSelectedProviderId(firstUnconnected?.provider.id ?? 'custom')
    }

    return (
        <div className="flex w-full flex-col gap-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-1">
                    <h1 className="font-display text-3xl font-extrabold text-black">
                        Integrations
                    </h1>
                    <p className="text-sm text-muted">
                        Connect the services your automations depend on, then manage their keys in one place.
                    </p>
                </div>
                <Button variant="primary" onPress={openNewIntegration}>
                    New integration
                </Button>
            </div>

            <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                <Card.Content className="grid gap-4 p-0 md:grid-cols-3">
                    <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                            Connected providers
                        </p>
                        <p className="mt-2 text-3xl font-extrabold text-foreground">
                            {integrations.filter((integration) => integration.isConnected).length}
                        </p>
                    </div>
                    <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                            Stored credentials
                        </p>
                        <p className="mt-2 text-3xl font-extrabold text-foreground">
                            {integrations.reduce(
                                (count, integration) => count + integration.storedKeyCount,
                                0,
                            )}
                        </p>
                    </div>
                    <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                            Next suggested setup
                        </p>
                        <p className="mt-2 text-sm text-foreground">
                            {getIntegrationProviderById(
                                integrations.find((integration) => !integration.isConnected)?.provider.id ?? 'custom',
                            ).label}
                        </p>
                    </div>
                </Card.Content>
            </Card>

            {loading ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 6 }).map((_, i) => (
                        <Skeleton key={i} className="h-36" />
                    ))}
                </div>
            ) : null}

            {!loading && error ? (
                <ThemedAlert
                    status="danger"
                    title="Unable to load integrations"
                    description={error}
                />
            ) : null}

            {!loading && !error ? (
                <IntegrationsGrid
                    integrations={integrations}
                    onManage={(providerId) => setSelectedProviderId(providerId)}
                />
            ) : null}

            <IntegrationModal
                integration={selectedIntegration}
                isOpen={selectedProviderId !== null}
                onOpenChange={(isOpen) => {
                    if (!isOpen) setSelectedProviderId(null)
                }}
                onSaved={refetch}
            />
        </div>
    )
}
