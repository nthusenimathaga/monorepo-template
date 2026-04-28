import { useEffect, useState } from 'react'
import { Button, Card, Input, Label, Modal, TextField } from '@heroui/react'
import { useNavigate } from '@tanstack/react-router'
import { apiClient } from '#/lib/api/core/client'
import { getApiErrorMessage } from '#/lib/api/core/errors'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import { RequirePermission } from '#/features/auth/ui/require-permission'
import { usePermissions } from '#/features/auth/model/use-permissions'
import { Breadcrumbs } from '#/components/breadcrumbs'
import type {
    CollectionRecord,
    Field,
    FieldType,
} from '#/lib/api/types/contracts'
import { useCollection } from '../model/use-collection'
import { serializeCollectionForm } from '../lib/field-form'

export function CollectionDetail({ collectionId }: { collectionId: string }) {
    const navigate = useNavigate()
    const { collection, fields, loading, error, refetch } =
        useCollection(collectionId)
    const { has } = usePermissions()
    const canUpdate = has('collections:update')
    const canDelete = has('collections:delete')

    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [dirty, setDirty] = useState(false)
    const [saving, setSaving] = useState(false)
    const [savedAt, setSavedAt] = useState<string | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const [deleteTableOpen, setDeleteTableOpen] = useState(false)

    useEffect(() => {
        if (collection) {
            setName(collection.name)
            setDescription(collection.description ?? '')
            setDirty(false)
        }
    }, [collection])

    const saveCollection = async () => {
        const result = serializeCollectionForm({ name, description })
        if (!result.ok) {
            setActionError(result.error)
            return
        }
        setSaving(true)
        setActionError(null)
        try {
            await apiClient.updateCollection(collectionId, {
                name: result.payload.name,
                description: result.payload.description ?? null,
            })
            setDirty(false)
            setSavedAt(new Date().toLocaleTimeString())
            await refetch()
        } catch (err) {
            setActionError(getApiErrorMessage(err) ?? 'Unable to save table.')
        } finally {
            setSaving(false)
        }
    }

    const removeCollection = async () => {
        setDeleteTableOpen(true)
    }

    const confirmRemoveCollection = async () => {
        setActionError(null)
        try {
            await apiClient.deleteCollection(collectionId)
            void navigate({ to: '/tables' })
            setDeleteTableOpen(false)
        } catch (err) {
            setActionError(getApiErrorMessage(err) ?? 'Unable to delete table.')
        }
    }

    if (loading) {
        return (
            <main className="page-wrap grid min-h-[300px] place-items-center">
                <p className="font-sans text-sm uppercase tracking-[0.2em] text-muted">
                    Loading table...
                </p>
            </main>
        )
    }

    if (error || !collection) {
        return (
            <ThemedAlert
                status="danger"
                title="Unable to load table"
                description={error ?? 'Table not found.'}
            />
        )
    }

    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            <Breadcrumbs
                items={[{ label: 'Tables', to: '/tables' }, { label: collection.name }]}
            />
            <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                <Card.Header className="flex flex-col items-start gap-2 p-0">
                    <Card.Title className="font-display text-3xl font-extrabold text-black">
                        {collection.name}
                    </Card.Title>
                    <Card.Description className="text-sm text-muted">
                        Table settings and field definitions.
                    </Card.Description>
                </Card.Header>
                <Card.Content className="mt-5 space-y-4 p-0">
                    <div className="grid gap-3 sm:grid-cols-2">
                        <TextField variant="secondary" isRequired isDisabled={!canUpdate}>
                            <Label className="text-sm font-semibold text-foreground">
                                Name
                            </Label>
                            <Input
                                className="h-11 border-border/90 bg-background"
                                value={name}
                                onChange={(e) => {
                                    setName(e.target.value)
                                    setDirty(true)
                                    setActionError(null)
                                }}
                            />
                        </TextField>
                        <TextField variant="secondary" isDisabled={!canUpdate}>
                            <Label className="text-sm font-semibold text-foreground">
                                Description
                            </Label>
                            <Input
                                className="h-11 border-border/90 bg-background"
                                value={description}
                                onChange={(e) => {
                                    setDescription(e.target.value)
                                    setDirty(true)
                                    setActionError(null)
                                }}
                            />
                        </TextField>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {canUpdate ? (
                            <Button
                                variant="primary"
                                onPress={() => void saveCollection()}
                                isDisabled={!dirty || saving}
                            >
                                {saving ? 'Saving...' : 'Save changes'}
                            </Button>
                        ) : null}
                        {canDelete ? (
                            <Button variant="danger" onPress={() => void removeCollection()}>
                                Delete table
                            </Button>
                        ) : null}
                        {savedAt ? (
                            <span className="text-xs text-muted">Saved at {savedAt}</span>
                        ) : null}
                    </div>

                    {actionError ? (
                        <ThemedAlert
                            status="danger"
                            title="Action failed"
                            description={actionError}
                        />
                    ) : null}
                </Card.Content>
            </Card>

            <FieldsCard
                collectionId={collectionId}
                fields={fields}
                onChange={() => void refetch()}
            />

            <RecordsPreview collectionId={collectionId} fields={fields} />

            <Modal>
                <Modal.Backdrop
                    isOpen={deleteTableOpen}
                    onOpenChange={setDeleteTableOpen}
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

function FieldsCard({
    collectionId,
    fields,
    onChange,
}: {
    collectionId: string
    fields: Field[]
    onChange: () => void
}) {
    const navigate = useNavigate()
    const { has } = usePermissions()
    const canUpdate = has('collections:update')
    const [actionError, setActionError] = useState<string | null>(null)
    const [pendingId, setPendingId] = useState<string | null>(null)
    const [deleteField, setDeleteField] = useState<Field | null>(null)

    const toggleRequired = async (field: Field) => {
        setPendingId(field.id)
        setActionError(null)
        try {
            await apiClient.updateField(collectionId, field.id, {
                required: !field.required,
            })
            onChange()
        } catch (err) {
            setActionError(getApiErrorMessage(err) ?? 'Unable to update field.')
        } finally {
            setPendingId(null)
        }
    }

    const removeField = async (field: Field) => {
        setDeleteField(field)
    }

    const confirmRemoveField = async () => {
        if (!deleteField) return
        setPendingId(field.id)
        setActionError(null)
        try {
            await apiClient.deleteField(collectionId, deleteField.id)
            onChange()
            setDeleteField(null)
        } catch (err) {
            setActionError(getApiErrorMessage(err) ?? 'Unable to delete field.')
        } finally {
            setPendingId(null)
        }
    }

    return (
        <Card className="border border-border/80 bg-surface p-5 sm:p-6">
            <Card.Header className="flex flex-wrap items-center justify-between gap-3 p-0">
                <div>
                    <Card.Title className="text-lg font-semibold text-black">
                        Fields
                    </Card.Title>
                    <Card.Description className="text-sm text-muted">
                        Describe the shape of each record in this table.
                    </Card.Description>
                </div>
                <RequirePermission perm="collections:update">
                    <Button
                        variant="primary"
                        onPress={() =>
                            void navigate({
                                to: '/tables/$tableId/fields/new',
                                params: { tableId: collectionId },
                            })
                        }
                    >
                        Add field
                    </Button>
                </RequirePermission>
            </Card.Header>

            <Card.Content className="mt-4 space-y-3 p-0">
                {actionError ? (
                    <ThemedAlert
                        status="danger"
                        title="Action failed"
                        description={actionError}
                    />
                ) : null}

                {fields.length === 0 ? (
                    <p className="text-sm text-muted">
                        No fields yet. Add one to start storing data.
                    </p>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b border-border/60 text-left text-xs uppercase tracking-[0.12em] text-muted">
                                    <th className="px-4 py-3 font-semibold">Name</th>
                                    <th className="px-4 py-3 font-semibold">Type</th>
                                    <th className="px-4 py-3 font-semibold">Required</th>
                                    <th className="px-4 py-3 font-semibold">Created</th>
                                    <th className="px-4 py-3 font-semibold text-right"></th>
                                </tr>
                            </thead>
                            <tbody>
                                {fields.map((field) => (
                                    <tr
                                        key={field.id}
                                        className="border-b border-border/40 last:border-0"
                                    >
                                        <td className="px-4 py-3 font-mono text-xs font-semibold text-black">
                                            {field.name}
                                        </td>
                                        <td className="px-4 py-3 text-muted">
                                            <span className="inline-flex rounded-full border border-border bg-muted/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                                                {field.type}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3 text-muted">
                                            {field.required ? 'Yes' : 'No'}
                                        </td>
                                        <td className="px-4 py-3 text-muted">
                                            {new Date(field.createdAt).toLocaleDateString()}
                                        </td>
                                        <td className="px-4 py-3 text-right">
                                            {canUpdate ? (
                                                <div className="flex items-center justify-end gap-2">
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        onPress={() => void toggleRequired(field)}
                                                        isDisabled={pendingId !== null}
                                                    >
                                                        {field.required ? 'Mark optional' : 'Mark required'}
                                                    </Button>
                                                    <Button
                                                        variant="danger"
                                                        size="sm"
                                                        onPress={() => void removeField(field)}
                                                        isDisabled={pendingId !== null}
                                                    >
                                                        Delete
                                                    </Button>
                                                </div>
                                            ) : null}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card.Content>

            <Modal>
                <Modal.Backdrop
                    isOpen={deleteField !== null}
                    onOpenChange={(isOpen) => {
                        if (!isOpen) setDeleteField(null)
                    }}
                    variant="blur"
                >
                    <Modal.Container size="md" scroll="inside">
                        <Modal.Dialog aria-label="Delete field confirmation">
                            <Modal.CloseTrigger />
                            <Modal.Header>
                                <Modal.Heading>Delete field?</Modal.Heading>
                            </Modal.Header>
                            <Modal.Body className="relative overflow-visible">
                                <p className="text-sm text-muted">
                                    {deleteField ? `Delete field "${deleteField.name}"?` : 'Delete this field?'}
                                </p>
                            </Modal.Body>
                            <Modal.Footer>
                                <Button variant="secondary" slot="close">
                                    Cancel
                                </Button>
                                <Button variant="danger" onPress={() => void confirmRemoveField()}>
                                    Delete
                                </Button>
                            </Modal.Footer>
                        </Modal.Dialog>
                    </Modal.Container>
                </Modal.Backdrop>
            </Modal>
        </Card>
    )
}

function RecordsPreview({
    collectionId,
    fields,
}: {
    collectionId: string
    fields: Field[]
}) {
    const [records, setRecords] = useState<CollectionRecord[]>([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        let cancelled = false
            ; (async () => {
                setLoading(true)
                setError(null)
                try {
                    const result = await apiClient.listCollectionRecords(collectionId, {
                        limit: 10,
                    })
                    if (!cancelled) setRecords(result.records)
                } catch (err) {
                    if (!cancelled)
                        setError(getApiErrorMessage(err) ?? 'Unable to load records.')
                } finally {
                    if (!cancelled) setLoading(false)
                }
            })()
        return () => {
            cancelled = true
        }
    }, [collectionId])

    return (
        <Card className="border border-border/80 bg-surface p-5 sm:p-6">
            <Card.Header className="flex flex-col items-start gap-1 p-0">
                <Card.Title className="text-lg font-semibold text-black">
                    Records preview
                </Card.Title>
                <Card.Description className="text-sm text-muted">
                    Read-only sample of the first 10 records. Records are created by the
                    workflow engine, API, and ingestion pipelines.
                </Card.Description>
            </Card.Header>

            <Card.Content className="mt-4 p-0">
                {loading ? (
                    <p className="text-sm uppercase tracking-[0.14em] text-muted">
                        Loading records...
                    </p>
                ) : error ? (
                    <ThemedAlert
                        status="danger"
                        title="Unable to load records"
                        description={error}
                    />
                ) : records.length === 0 ? (
                    <p className="text-sm text-muted">No records yet.</p>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b border-border/60 text-left text-xs uppercase tracking-[0.12em] text-muted">
                                    <th className="px-4 py-3 font-semibold">ID</th>
                                    {fields.map((f) => (
                                        <th key={f.id} className="px-4 py-3 font-semibold">
                                            {f.name}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {records.map((record) => (
                                    <tr
                                        key={record.id}
                                        className="border-b border-border/40 last:border-0"
                                    >
                                        <td className="px-4 py-3 font-mono text-[11px] text-muted">
                                            {record.id.slice(0, 8)}
                                        </td>
                                        {fields.map((f) => (
                                            <td key={f.id} className="px-4 py-3 text-muted">
                                                {formatRecordValue(record.values[f.name], f.type)}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card.Content>
        </Card>
    )
}

function formatRecordValue(value: unknown, type: FieldType): string {
    if (value === null || value === undefined) return '—'
    if (type === 'json') return JSON.stringify(value)
    if (type === 'datetime') return new Date(String(value)).toLocaleString()
    return String(value)
}
