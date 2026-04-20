import { useState } from 'react';
import { Button, Card } from '@heroui/react';
import { apiClient } from '#/lib/api/core/client';
import { ThemedAlert } from '#/features/auth/ui/themed-alert';
import { usePermissions } from '#/features/auth/model/use-permissions';
import { useSecrets } from '../model/use-secrets';

export function SecretsList() {
    const { secrets, loading, error, refetch } = useSecrets();
    const { has } = usePermissions();
    const canWrite = has('secrets:write');
    const canDelete = has('secrets:delete');

    const [showForm, setShowForm] = useState(false);
    const [keyInput, setKeyInput] = useState('');
    const [valueInput, setValueInput] = useState('');
    const [descriptionInput, setDescriptionInput] = useState('');
    const [formError, setFormError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    const [deleteError, setDeleteError] = useState<string | null>(null);
    const [deletingId, setDeletingId] = useState<string | null>(null);

    const handleAdd = async (e: React.FormEvent) => {
        e.preventDefault();
        setFormError(null);
        setSubmitting(true);

        try {
            await apiClient.upsertSecret({
                key: keyInput.trim(),
                value: valueInput,
                description: descriptionInput.trim() || undefined,
            });
            setKeyInput('');
            setValueInput('');
            setDescriptionInput('');
            setShowForm(false);
            await refetch();
        } catch {
            setFormError('Unable to save the secret. Please try again.');
        } finally {
            setSubmitting(false);
        }
    };

    const handleDelete = async (secretKey: string) => {
        setDeleteError(null);
        setDeletingId(secretKey);
        try {
            await apiClient.deleteSecret(secretKey);
            await refetch();
        } catch {
            setDeleteError('Unable to delete this secret. Please try again.');
        } finally {
            setDeletingId(null);
        }
    };

    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="font-display text-3xl font-extrabold text-black">Secrets</h1>
                {canWrite ? (
                    <Button
                        variant="primary"
                        onPress={() => {
                            setFormError(null);
                            setShowForm((v) => !v);
                        }}
                    >
                        {showForm ? 'Cancel' : 'Add secret'}
                    </Button>
                ) : null}
            </div>

            {deleteError && (
                <ThemedAlert status="danger" title="Delete failed" description={deleteError} />
            )}

            {/* Add secret inline form */}
            {showForm && (
                <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                    <Card.Header className="p-0 pb-4">
                        <Card.Title className="text-base font-semibold text-black">
                            New secret
                        </Card.Title>
                        <Card.Description className="mt-1 text-sm text-muted">
                            Values are write-only — they are never returned by the API after saving.
                        </Card.Description>
                    </Card.Header>

                    {formError && (
                        <div className="mb-4">
                            <ThemedAlert status="danger" title="Save failed" description={formError} />
                        </div>
                    )}

                    <form onSubmit={(e) => void handleAdd(e)} className="flex flex-col gap-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="flex flex-col gap-1.5">
                                <label
                                    htmlFor="secret-key"
                                    className="text-xs font-semibold uppercase tracking-[0.12em] text-muted"
                                >
                                    Key <span className="text-danger">*</span>
                                </label>
                                <input
                                    id="secret-key"
                                    type="text"
                                    value={keyInput}
                                    onChange={(e) => setKeyInput(e.target.value)}
                                    placeholder="MY_API_KEY"
                                    required
                                    className="rounded-lg border border-border/80 bg-background px-3 py-2 font-mono text-sm text-black placeholder:text-muted/50 focus:outline-none focus:ring-2 focus:ring-primary/40"
                                />
                            </div>

                            <div className="flex flex-col gap-1.5">
                                <label
                                    htmlFor="secret-description"
                                    className="text-xs font-semibold uppercase tracking-[0.12em] text-muted"
                                >
                                    Description
                                </label>
                                <input
                                    id="secret-description"
                                    type="text"
                                    value={descriptionInput}
                                    onChange={(e) => setDescriptionInput(e.target.value)}
                                    placeholder="Optional description"
                                    className="rounded-lg border border-border/80 bg-background px-3 py-2 text-sm text-black placeholder:text-muted/50 focus:outline-none focus:ring-2 focus:ring-primary/40"
                                />
                            </div>
                        </div>

                        <div className="flex flex-col gap-1.5">
                            <label
                                htmlFor="secret-value"
                                className="text-xs font-semibold uppercase tracking-[0.12em] text-muted"
                            >
                                Value <span className="text-danger">*</span>
                            </label>
                            <input
                                id="secret-value"
                                type="password"
                                value={valueInput}
                                onChange={(e) => setValueInput(e.target.value)}
                                placeholder="••••••••"
                                required
                                autoComplete="new-password"
                                className="rounded-lg border border-border/80 bg-background px-3 py-2 font-mono text-sm text-black placeholder:text-muted/50 focus:outline-none focus:ring-2 focus:ring-primary/40"
                            />
                        </div>

                        <div className="flex justify-end gap-3 pt-1">
                            <Button
                                type="submit"
                                variant="primary"
                                isLoading={submitting}
                                isDisabled={submitting || keyInput.trim() === '' || valueInput === ''}
                            >
                                {submitting ? 'Saving…' : 'Save secret'}
                            </Button>
                        </div>
                    </form>
                </Card>
            )}

            {/* List */}
            {loading && (
                <p className="text-sm uppercase tracking-[0.14em] text-muted">Loading secrets...</p>
            )}

            {!loading && error && (
                <ThemedAlert status="danger" title="Unable to load secrets" description={error} />
            )}

            {!loading && !error && secrets.length === 0 && !showForm && (
                <Card className="border border-border/80 bg-surface p-8 text-center">
                    <p className="text-sm text-muted">
                        No secrets yet. Click "Add secret" to store your first one.
                    </p>
                </Card>
            )}

            {!loading && secrets.length > 0 && (
                <Card className="border border-border/80 bg-surface">
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b border-border/60 text-left text-xs uppercase tracking-[0.12em] text-muted">
                                    <th className="px-4 py-3 font-semibold">Key</th>
                                    <th className="px-4 py-3 font-semibold">Description</th>
                                    <th className="px-4 py-3 font-semibold">Created</th>
                                    <th className="px-4 py-3 font-semibold">Updated</th>
                                    <th className="px-4 py-3 font-semibold"></th>
                                </tr>
                            </thead>
                            <tbody>
                                {secrets.map((secret) => (
                                    <tr
                                        key={secret.id}
                                        className="border-b border-border/40 last:border-0"
                                    >
                                        <td className="px-4 py-3 font-mono text-xs font-semibold text-black">
                                            {secret.key}
                                        </td>
                                        <td className="px-4 py-3 text-muted">
                                            {secret.description ?? (
                                                <span className="text-muted/40">—</span>
                                            )}
                                        </td>
                                        <td className="px-4 py-3 text-muted">
                                            {new Date(secret.createdAt).toLocaleDateString()}
                                        </td>
                                        <td className="px-4 py-3 text-muted">
                                            {new Date(secret.updatedAt).toLocaleDateString()}
                                        </td>
                                        <td className="px-4 py-3">
                                            {canDelete ? (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    isLoading={deletingId === secret.key}
                                                    isDisabled={deletingId !== null}
                                                    onPress={() => void handleDelete(secret.key)}
                                                >
                                                    Delete
                                                </Button>
                                            ) : null}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </Card>
            )}
        </div>
    );
}
