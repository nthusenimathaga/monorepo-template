import { useEffect, useMemo, useState } from 'react'
import { Button, Card, Modal } from '@heroui/react'
import { apiClient } from '#/lib/api/core/client'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import type { SecretWorkflowUsage, TenantSecret } from '#/lib/api/types/contracts'
import type { IntegrationSummary } from '../model/use-integrations'

type DeleteState = {
    key: string
    usages: SecretWorkflowUsage[] | null
    error: string | null
    loading: boolean
}

export function IntegrationModal({
    integration,
    isOpen,
    onOpenChange,
    onSaved,
}: {
    integration: IntegrationSummary | null
    isOpen: boolean
    onOpenChange: (isOpen: boolean) => void
    onSaved: () => Promise<void>
}) {
    const [keyInput, setKeyInput] = useState('')
    const [valueInput, setValueInput] = useState('')
    const [descriptionInput, setDescriptionInput] = useState('')
    const [submitting, setSubmitting] = useState(false)
    const [formError, setFormError] = useState<string | null>(null)
    const [deleteState, setDeleteState] = useState<DeleteState | null>(null)
    const [deletingKey, setDeletingKey] = useState<string | null>(null)

    useEffect(() => {
        if (!integration || !isOpen) return
        setKeyInput(integration.provider.suggestedKey)
        setValueInput('')
        setDescriptionInput('')
        setFormError(null)
        setDeleteState(null)
        setDeletingKey(null)
    }, [integration, isOpen])

    const providerSecrets = integration?.secrets ?? []

    const headerCopy = useMemo(() => {
        if (!integration) return null
        return integration.isConnected ? 'Manage credentials' : 'Add your first credential'
    }, [integration])

    const requestDelete = async (secret: TenantSecret) => {
        setDeleteState({ key: secret.key, usages: null, error: null, loading: true })

        try {
            const result = await apiClient.listSecretUsages(secret.key)
            setDeleteState({
                key: secret.key,
                usages: result.usages,
                error: null,
                loading: false,
            })
        } catch {
            setDeleteState({
                key: secret.key,
                usages: null,
                error: 'Unable to load usage data for this key.',
                loading: false,
            })
        }
    }

    const handleSubmit = async () => {
        if (!integration) return

        setSubmitting(true)
        setFormError(null)

        try {
            await apiClient.upsertSecret({
                key: keyInput.trim(),
                value: valueInput,
                description: descriptionInput.trim() || undefined,
            })
            await onSaved()
            setValueInput('')
            setDescriptionInput('')
        } catch {
            setFormError('Unable to save this credential right now.')
        } finally {
            setSubmitting(false)
        }
    }

    const handleDelete = async () => {
        if (!deleteState) return

        setDeletingKey(deleteState.key)
        try {
            await apiClient.deleteSecret(deleteState.key)
            setDeleteState(null)
            await onSaved()
        } catch {
            setDeleteState((current) =>
                current
                    ? {
                        ...current,
                        error: 'Unable to delete this credential right now.',
                    }
                    : current,
            )
        } finally {
            setDeletingKey(null)
        }
    }

    return (
        <Modal>
            <Modal.Backdrop isOpen={isOpen} onOpenChange={onOpenChange} variant="blur">
                <Modal.Container size="lg" scroll="inside">
                    <Modal.Dialog aria-label="Integration manager" className="max-w-3xl">
                        <Modal.CloseTrigger />
                        <Modal.Header className="items-start">
                            <div>
                                <Modal.Heading>
                                    {integration?.provider.label ?? 'Integration'}
                                </Modal.Heading>
                                <p className="mt-1 text-sm text-muted">
                                    {headerCopy}
                                </p>
                            </div>
                        </Modal.Header>
                        <Modal.Body className="relative flex flex-col gap-5 overflow-visible">
                            {integration ? (
                                <>
                                    {formError ? (
                                        <ThemedAlert
                                            status="danger"
                                            title="Save failed"
                                            description={formError}
                                        />
                                    ) : null}

                                    <Card className="border border-border/80 bg-surface p-4">
                                        <Card.Header className="p-0 pb-3">
                                            <Card.Title className="text-base font-semibold text-foreground">
                                                Add or rotate a key
                                            </Card.Title>
                                            <Card.Description className="mt-1 text-sm text-muted">
                                                Existing keys can be rotated by saving the same key name again.
                                            </Card.Description>
                                        </Card.Header>
                                        <Card.Content className="grid gap-3 p-0 md:grid-cols-2">
                                            <label className="flex flex-col gap-1.5 text-sm text-foreground md:col-span-2">
                                                <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                                                    Key
                                                </span>
                                                <input
                                                    value={keyInput}
                                                    onChange={(event) => setKeyInput(event.target.value)}
                                                    placeholder={integration.provider.suggestedKey}
                                                    className="w-full rounded-xl border border-border/80 bg-background px-3 py-2 text-sm text-foreground outline-none ring-0 transition focus:border-primary/40"
                                                />
                                            </label>
                                            <label className="flex flex-col gap-1.5 text-sm text-foreground md:col-span-2">
                                                <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                                                    Value
                                                </span>
                                                <input
                                                    type="password"
                                                    value={valueInput}
                                                    onChange={(event) => setValueInput(event.target.value)}
                                                    placeholder="••••••••"
                                                    autoComplete="new-password"
                                                    className="w-full rounded-xl border border-border/80 bg-background px-3 py-2 text-sm text-foreground outline-none ring-0 transition focus:border-primary/40"
                                                />
                                            </label>
                                            <label className="flex flex-col gap-1.5 text-sm text-foreground md:col-span-2">
                                                <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                                                    Description
                                                </span>
                                                <input
                                                    value={descriptionInput}
                                                    onChange={(event) => setDescriptionInput(event.target.value)}
                                                    placeholder="Optional note for your team"
                                                    className="w-full rounded-xl border border-border/80 bg-background px-3 py-2 text-sm text-foreground outline-none ring-0 transition focus:border-primary/40"
                                                />
                                            </label>
                                        </Card.Content>
                                    </Card>

                                    <Card className="border border-border/80 bg-surface">
                                        <Card.Header className="border-b border-border/60 p-4">
                                            <Card.Title className="text-base font-semibold text-foreground">
                                                Stored keys ({providerSecrets.length})
                                            </Card.Title>
                                        </Card.Header>
                                        <Card.Content className="p-0">
                                            {providerSecrets.length === 0 ? (
                                                <div className="p-5 text-sm text-muted">
                                                    No keys stored for this integration yet.
                                                </div>
                                            ) : (
                                                <div className="divide-y divide-border/50">
                                                    {providerSecrets.map((secret) => (
                                                        <div
                                                            key={secret.id}
                                                            className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                                                        >
                                                            <div className="min-w-0">
                                                                <p className="truncate font-mono text-sm font-semibold text-foreground">
                                                                    {secret.key}
                                                                </p>
                                                                <p className="mt-1 text-xs text-muted">
                                                                    {secret.description || 'No description'}
                                                                </p>
                                                            </div>
                                                            <Button
                                                                variant="outline"
                                                                size="sm"
                                                                onPress={() => void requestDelete(secret)}
                                                                isDisabled={deletingKey !== null}
                                                            >
                                                                Delete
                                                            </Button>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </Card.Content>
                                    </Card>

                                    {deleteState ? (
                                        <Card className="border border-danger/20 bg-danger/5 p-4">
                                            <Card.Header className="p-0 pb-2">
                                                <Card.Title className="text-base font-semibold text-foreground">
                                                    Delete {deleteState.key}?
                                                </Card.Title>
                                                <Card.Description className="mt-1 text-sm text-muted">
                                                    This cannot be undone. Any automation still using the key will fail.
                                                </Card.Description>
                                            </Card.Header>
                                            <Card.Content className="flex flex-col gap-3 p-0">
                                                {deleteState.loading ? (
                                                    <p className="text-sm text-muted">Checking where this key is used…</p>
                                                ) : null}
                                                {deleteState.error ? (
                                                    <ThemedAlert
                                                        status="warning"
                                                        title="Usage check incomplete"
                                                        description={deleteState.error}
                                                    />
                                                ) : null}
                                                {!deleteState.loading && deleteState.usages && deleteState.usages.length > 0 ? (
                                                    <div className="rounded-xl border border-border/70 bg-background p-3 text-sm text-muted">
                                                        <p className="mb-2 font-semibold text-foreground">
                                                            Used by {deleteState.usages.length} published workflow{deleteState.usages.length === 1 ? '' : 's'}:
                                                        </p>
                                                        <ul className="space-y-2">
                                                            {deleteState.usages.map((usage) => (
                                                                <li key={usage.versionId}>
                                                                    <span className="font-semibold text-foreground">
                                                                        {usage.workflowName}
                                                                    </span>
                                                                    <span className="ml-2 text-xs">v{usage.version}</span>
                                                                </li>
                                                            ))}
                                                        </ul>
                                                    </div>
                                                ) : null}
                                            </Card.Content>
                                            <Card.Footer className="justify-end gap-2 p-0 pt-4">
                                                <Button
                                                    variant="outline"
                                                    onPress={() => setDeleteState(null)}
                                                    isDisabled={deletingKey !== null}
                                                >
                                                    Cancel
                                                </Button>
                                                <Button
                                                    variant="danger"
                                                    onPress={() => void handleDelete()}
                                                    isPending={deletingKey === deleteState.key}
                                                    isDisabled={deleteState.loading}
                                                >
                                                    Delete key
                                                </Button>
                                            </Card.Footer>
                                        </Card>
                                    ) : null}
                                </>
                            ) : null}
                        </Modal.Body>
                        <Modal.Footer>
                            <Button variant="secondary" slot="close">
                                Close
                            </Button>
                            <Button
                                onPress={() => void handleSubmit()}
                                isPending={submitting}
                                isDisabled={keyInput.trim() === '' || valueInput === ''}
                            >
                                Save key
                            </Button>
                        </Modal.Footer>
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </Modal>
    )
}