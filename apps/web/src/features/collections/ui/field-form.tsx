import { useState } from 'react'
import { Button, Card, Input, Label, TextField } from '@heroui/react'
import { useNavigate } from '@tanstack/react-router'
import { apiClient } from '#/lib/api/core/client'
import { getApiErrorMessage } from '#/lib/api/core/errors'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import type { FieldType } from '#/lib/api/types/contracts'
import { FIELD_TYPES, serializeFieldForm } from '../lib/field-form'

export function FieldForm({ collectionId }: { collectionId: string }) {
    const navigate = useNavigate()
    const [name, setName] = useState('')
    const [type, setType] = useState<FieldType>('text')
    const [required, setRequired] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [formError, setFormError] = useState<string | null>(null)

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault()
        const result = serializeFieldForm({ name, type, required })
        if (!result.ok) {
            setFormError(result.error)
            return
        }
        setSubmitting(true)
        setFormError(null)
        try {
            await apiClient.createField(collectionId, result.payload)
            void navigate({
                to: '/tables/$tableId',
                params: { tableId: collectionId },
            })
        } catch (err) {
            setFormError(getApiErrorMessage(err) ?? 'Unable to create field.')
        } finally {
            setSubmitting(false)
        }
    }

    const typeHelp = FIELD_TYPES.find((t) => t.value === type)?.helpText ?? ''

    return (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
            <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                <Card.Header className="flex flex-col items-start gap-2 p-0">
                    <Card.Title className="font-display text-3xl font-extrabold text-black">
                        New field
                    </Card.Title>
                    <Card.Description className="text-sm text-muted">
                        Fields define the shape of each record. Types cannot be changed
                        after creation.
                    </Card.Description>
                </Card.Header>
                <Card.Content className="mt-5 space-y-4 p-0">
                    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                        <TextField variant="secondary" isRequired>
                            <Label className="text-sm font-semibold text-foreground">
                                Name
                            </Label>
                            <Input
                                className="h-11 border-border/90 bg-background"
                                placeholder="email_address"
                                value={name}
                                onChange={(e) => {
                                    setName(e.target.value)
                                    setFormError(null)
                                }}
                            />
                            <p className="mt-1 text-xs text-muted">
                                Must start with a letter; letters, numbers and underscores only.
                            </p>
                        </TextField>

                        <div className="flex flex-col gap-1.5">
                            <label
                                htmlFor="field-type"
                                className="text-sm font-semibold text-foreground"
                            >
                                Type
                            </label>
                            <select
                                id="field-type"
                                className="h-11 rounded-lg border border-border/90 bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                                value={type}
                                onChange={(e) => {
                                    setType(e.target.value as FieldType)
                                    setFormError(null)
                                }}
                            >
                                {FIELD_TYPES.map((t) => (
                                    <option key={t.value} value={t.value}>
                                        {t.label}
                                    </option>
                                ))}
                            </select>
                            <p className="text-xs text-muted">{typeHelp}</p>
                        </div>

                        <label className="flex items-center gap-2 text-sm text-foreground">
                            <input
                                type="checkbox"
                                checked={required}
                                onChange={(e) => setRequired(e.target.checked)}
                                className="h-4 w-4 rounded border-border/90 bg-background"
                            />
                            Required (record creation fails if this value is missing)
                        </label>

                        {formError ? (
                            <ThemedAlert
                                status="danger"
                                title="Validation failed"
                                description={formError}
                            />
                        ) : null}

                        <div className="flex justify-end gap-3 pt-1">
                            <Button
                                variant="outline"
                                type="button"
                                onPress={() =>
                                    void navigate({
                                        to: '/tables/$tableId',
                                        params: { tableId: collectionId },
                                    })
                                }
                            >
                                Cancel
                            </Button>
                            <Button type="submit" variant="primary" isDisabled={submitting}>
                                {submitting ? 'Creating...' : 'Create field'}
                            </Button>
                        </div>
                    </form>
                </Card.Content>
            </Card>
        </div>
    )
}
