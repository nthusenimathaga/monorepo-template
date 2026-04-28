import { useMemo, useState } from 'react'
import { Button, Card, Input, Label, Modal, TextField } from '@heroui/react'
import { useNavigate } from '@tanstack/react-router'
import { apiClient } from '#/lib/api/core/client'
import { getApiErrorMessage } from '#/lib/api/core/errors'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import { RequirePermission } from '#/features/auth/ui/require-permission'
import { usePermissions } from '#/features/auth/model/use-permissions'
import { Breadcrumbs } from '#/components/breadcrumbs'
import { serializeCollectionForm } from '../lib/field-form'
import { useCollections } from '../model/use-collections'

export function CollectionsList() {
    const navigate = useNavigate()
    const { collections, loading, error, refetch } = useCollections()
    const { has } = usePermissions()
    const canCreate = has('collections:create')
    const canDelete = has('collections:delete')

    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [submitting, setSubmitting] = useState(false)
    const [actionError, setActionError] = useState<string | null>(null)
    const [deleteCollectionId, setDeleteCollectionId] = useState<string | null>(null)

    const sorted = useMemo(
        () =>
            [...collections].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        [collections],
    )

    const createCollection = async () => {
        const result = serializeCollectionForm({ name, description })
        if (!result.ok) {
            setActionError(result.error)
            return
        }
        setSubmitting(true)
        setActionError(null)
        try {
            await apiClient.createCollection(result.payload)
            setName('')
            setDescription('')
            await refetch()
        } catch (err) {
            setActionError(
                getApiErrorMessage(err) ?? 'Unable to create collection right now.',
            )
        } finally {
            setSubmitting(false)
        }
    }

    const removeCollection = async (collectionId: string) => {
        setDeleteCollectionId(collectionId)
    }

    const confirmRemoveCollection = async () => {
        if (!deleteCollectionId) return
        setActionError(null)
        try {
            await apiClient.deleteCollection(deleteCollectionId)
            await refetch()
            setDeleteCollectionId(null)
        } catch (err) {
            setActionError(
                getApiErrorMessage(err) ?? 'Unable to delete table right now.',
            )
        }
    }

    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            <Breadcrumbs items={[{ label: 'Tables' }]} />
            <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                <Card.Header className="flex flex-col items-start gap-2 p-0">
                    <Card.Title className="font-display text-3xl font-extrabold text-black">
                        Tables
                    </Card.Title>
                    <Card.Description className="text-sm text-muted">
                        Define the data model automations can read from and write to.
                    </Card.Description>
                </Card.Header>
                <Card.Content className="mt-5 space-y-4 p-0">
                    <RequirePermission perm="collections:create">
                        <form
                            className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
                            onSubmit={(event) => {
                                event.preventDefault()
                                void createCollection()
                            }}
                        >
                            <TextField isRequired variant="secondary">
                                <Label className="text-sm font-semibold text-foreground">
                                    Name
                                </Label>
                                <Input
                                    className="h-11 border-border/90 bg-background"
                                    placeholder="customers"
                                    value={name}
                                    onChange={(event) => {
                                        setName(event.target.value)
                                        setActionError(null)
                                    }}
                                />
                            </TextField>
                            <TextField variant="secondary">
                                <Label className="text-sm font-semibold text-foreground">
                                    Description (optional)
                                </Label>
                                <Input
                                    className="h-11 border-border/90 bg-background"
                                    placeholder="Records for each customer"
                                    value={description}
                                    onChange={(event) => {
                                        setDescription(event.target.value)
                                        setActionError(null)
                                    }}
                                />
                            </TextField>
                            <div className="flex items-end">
                                <Button
                                    type="submit"
                                    variant="primary"
                                    className="h-11 w-full sm:w-auto"
                                    isDisabled={submitting || !canCreate}
                                >
                                    {submitting ? 'Creating...' : 'New table'}
                                </Button>
                            </div>
                        </form>
                    </RequirePermission>

                    {actionError ? (
                        <ThemedAlert
                            status="danger"
                            title="Action failed"
                            description={actionError}
                        />
                    ) : null}
                    {error ? (
                        <ThemedAlert
                            status="danger"
                            title="Load failed"
                            description={error}
                        />
                    ) : null}
                </Card.Content>
            </Card>

            <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                <Card.Content className="space-y-4 p-0">
                    {loading ? (
                        <p className="text-sm uppercase tracking-[0.14em] text-muted">
                            Loading tables...
                        </p>
                    ) : sorted.length === 0 ? (
                        <p className="text-sm text-muted">
                            No tables yet. Create one above to get started.
                        </p>
                    ) : (
                        <ul className="space-y-3">
                            {sorted.map((collection) => (
                                <li
                                    key={collection.id}
                                    className="rounded-xl border border-border/80 bg-background p-4"
                                >
                                    <div className="flex flex-wrap items-start justify-between gap-3">
                                        <div className="space-y-2">
                                            <p className="font-mono text-base font-semibold text-foreground">
                                                {collection.name}
                                            </p>
                                            <span className="text-xs text-muted">
                                                Updated{' '}
                                                {new Date(collection.updatedAt).toLocaleString()}
                                            </span>
                                            {collection.description ? (
                                                <p className="text-sm leading-6 text-muted">
                                                    {collection.description}
                                                </p>
                                            ) : null}
                                        </div>

                                        <div className="flex items-center gap-2">
                                            <Button
                                                variant="outline"
                                                onPress={() =>
                                                    void navigate({
                                                        to: '/tables/$tableId',
                                                        params: { tableId: collection.id },
                                                    })
                                                }
                                            >
                                                Open
                                            </Button>
                                            {canDelete ? (
                                                <Button
                                                    variant="danger"
                                                    onPress={() => void removeCollection(collection.id)}
                                                >
                                                    Delete
                                                </Button>
                                            ) : null}
                                        </div>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </Card.Content>
            </Card>

            <Modal>
                <Modal.Backdrop
                    isOpen={deleteCollectionId !== null}
                    onOpenChange={(isOpen) => {
                        if (!isOpen) setDeleteCollectionId(null)
                    }}
                    variant="blur"
                >
                    <Modal.Container size="md" scroll="inside">
                        <Modal.Dialog aria-label="Delete table confirmation">
                            <Modal.CloseTrigger />
                            <Modal.Header>
                                <Modal.Heading>Delete table?</Modal.Heading>
                            </Modal.Header>
                            <Modal.Body className="relative overflow-visible">
                                <p className="text-sm text-muted">
                                    Deleting this table will delete all of its fields and records.
                                </p>
                            </Modal.Body>
                            <Modal.Footer>
                                <Button variant="secondary" slot="close">
                                    Cancel
                                </Button>
                                <Button variant="danger" onPress={() => void confirmRemoveCollection()}>
                                    Delete
                                </Button>
                            </Modal.Footer>
                        </Modal.Dialog>
                    </Modal.Container>
                </Modal.Backdrop>
            </Modal>
        </div>
    )
}
