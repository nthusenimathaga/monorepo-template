import { Button, Card } from '@heroui/react'
import { KeyRound, Plug2 } from 'lucide-react'
import type { IntegrationSummary } from '../model/use-integrations'

export function IntegrationCard({
    integration,
    onManage,
}: {
    integration: IntegrationSummary
    onManage: () => void
}) {
    return (
        <Card className="overflow-hidden border border-border/80 bg-surface">
            <div
                aria-hidden="true"
                className={`h-20 bg-gradient-to-br ${integration.provider.accentClassName}`}
            />
            <Card.Content className="-mt-8 flex flex-col gap-4 p-5">
                <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="flex size-11 items-center justify-center rounded-2xl border border-border/70 bg-background text-foreground shadow-sm">
                            <Plug2 className="size-5" />
                        </div>
                        <div>
                            <Card.Title className="text-lg font-bold text-foreground">
                                {integration.provider.label}
                            </Card.Title>
                            <Card.Description className="mt-1 text-sm text-muted">
                                {integration.provider.description}
                            </Card.Description>
                        </div>
                    </div>
                    <span
                        className={[
                            'inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em]',
                            integration.isConnected
                                ? 'border-success/30 bg-success/10 text-success'
                                : 'border-border bg-background text-muted',
                        ].join(' ')}
                    >
                        {integration.isConnected ? 'Connected' : 'Not connected'}
                    </span>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-2xl border border-border/70 bg-background/70 px-3 py-2.5">
                    <div className="flex items-center gap-2 text-sm text-muted">
                        <KeyRound className="size-4" />
                        <span>
                            {integration.storedKeyCount}{' '}
                            {integration.storedKeyCount === 1 ? 'stored key' : 'stored keys'}
                        </span>
                    </div>
                    <Button variant="outline" size="sm" onPress={onManage}>
                        {integration.isConnected ? 'Manage' : 'Connect'}
                    </Button>
                </div>
            </Card.Content>
        </Card>
    )
}