import { useState, useMemo } from 'react';
import { Button, Card } from '@heroui/react';
import { apiClient } from '#/lib/api/core/client';
import { ThemedAlert } from '#/features/auth/ui/themed-alert';
import { usePermissions } from '#/features/auth/model/use-permissions';
import { useSecrets } from '../model/use-secrets';
import type { SecretWorkflowUsage } from '#/lib/api/types/contracts';

const SECRET_KEY_HELP =
    'Allowed characters: letters, numbers, underscores, dashes. Max 64 chars.';
const SECRET_VALUE_HELP =
    'Any non-empty string up to 8192 characters. Never returned by the API after saving.';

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
    const [showValue, setShowValue] = useState(false);

    const [deleteError, setDeleteError] = useState<string | null>(null);
    const [deletingId, setDeletingId] = useState<string | null>(null);

    const [confirmKey, setConfirmKey] = useState<string | null>(null);
    const [confirmUsages, setConfirmUsages] = useState<SecretWorkflowUsage[] | null>(null);
    const [confirmLoading, setConfirmLoading] = useState(false);
    const [confirmError, setConfirmError] = useState<string | null>(null);

    const existingKeys = useMemo(() => new Set(secrets.map((s) => s.key)), [secrets]);
    const trimmedKey = keyInput.trim();
    const isRotation = trimmedKey.length > 0 && existingKeys.has(trimmedKey);

    const handleAdd = async (e: React.FormEvent) => {
        e.preventDefault();
        setFormError(null);
        setSubmitting(true);

        try {
            await apiClient.upsertSecret({
                key: trimmedKey,
                value: valueInput,
                description: descriptionInput.trim() || undefined,
            });
            setKeyInput('');
            setValueInput('');
            setDescriptionInput('');
            setShowValue(false);
            setShowForm(false);
            await refetch();
        } catch {
            setFormError('Unable to save the integration. Please try again.');
        } finally {
            setSubmitting(false);
        }
    };

    const openDeleteConfirm = async (secretKey: string) => {
        setConfirmKey(secretKey);
        setConfirmUsages(null);
        setConfirmError(null);
        setConfirmLoading(true);
        try {
            const result = await apiClient.listSecretUsages(secretKey);
            setConfirmUsages(result.usages);
        } catch {
            setConfirmError(
                'Unable to check where this integration is used. Deleting may break running workflows.',
            );
            setConfirmUsages([]);
        } finally {
            setConfirmLoading(false);
        }
    };

    const closeDeleteConfirm = () => {
        setConfirmKey(null);
        setConfirmUsages(null);
        setConfirmError(null);
        setConfirmLoading(false);
    };

    const handleConfirmedDelete = async () => {
        if (!confirmKey) return;
        const secretKey = confirmKey;
        setDeleteError(null);
        setDeletingId(secretKey);
        try {
            await apiClient.deleteSecret(secretKey);
            closeDeleteConfirm();
            await refetch();
        } catch {
            setDeleteError('Unable to delete this integration. Please try again.');
        } finally {
            setDeletingId(null);
        }
    };

    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="font-display text-3xl font-extrabold text-black">Integrations</h1>
                {canWrite ? (
                    <Button
                        variant="primary"
                        onPress={() => {
                            setFormError(null);
                            setShowValue(false);
                            setShowForm((v) => !v);
                        }}
                    >
                        {showForm ? 'Cancel' : 'Add integration'}
                    </Button>
                ) : null}
            </div>

            {deleteError && (
                <ThemedAlert status="danger" title="Delete failed" description={deleteError} />
            )}

            {showForm && (
                <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                    <Card.Header className="p-0 pb-4">
                        <Card.Title className="text-base font-semibold text-black">
                            {isRotation ? 'Rotate integration' : 'New integration'}
                        </Card.Title>
                        <Card.Description className="mt-1 text-sm text-muted">
                            {isRotation
                                ? 'This key already exists. Saving will overwrite the stored value.'
                                : 'Values are write-only — they are never returned by the API after saving.'}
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
                                <p className="text-xs text-muted">{SECRET_KEY_HELP}</p>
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
                            <div className="relative flex items-center">
                                <input
                                    id="secret-value"
                                    type={showValue ? 'text' : 'password'}
                                    value={valueInput}
                                    onChange={(e) => setValueInput(e.target.value)}
                                    placeholder="••••••••"
                                    required
                                    autoComplete="new-password"
                                    className="w-full rounded-lg border border-border/80 bg-background px-3 py-2 pr-20 font-mono text-sm text-black placeholder:text-muted/50 focus:outline-none focus:ring-2 focus:ring-primary/40"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowValue((v) => !v)}
                                    className="absolute right-2 rounded-md px-2 py-1 text-xs font-semibold uppercase tracking-[0.12em] text-muted hover:text-black"
                                    aria-pressed={showValue}
                                    aria-label={showValue ? 'Hide secret value' : 'Show secret value'}
                                >
                                    {showValue ? 'Hide' : 'Show'}
                                </button>
                            </div>
                            <p className="text-xs text-muted">{SECRET_VALUE_HELP}</p>
                        </div>

                        <div className="flex justify-end gap-3 pt-1">
                            <Button
                                type="submit"
                                variant="primary"
                                isLoading={submitting}
                                isDisabled={submitting || trimmedKey === '' || valueInput === ''}
                            >
                                {submitting
                                    ? isRotation
                                        ? 'Rotating…'
                                        : 'Saving…'
                                    : isRotation
                                        ? 'Rotate'
                                        : 'Save integration'}
                            </Button>
                        </div>
                    </form>
                </Card>
            )}

            {loading && (
                <p className="text-sm uppercase tracking-[0.14em] text-muted">Loading integrations...</p>
            )}

            {!loading && error && (
                <ThemedAlert status="danger" title="Unable to load integrations" description={error} />
            )}

            {!loading && !error && secrets.length === 0 && !showForm && (
                <Card className="border border-border/80 bg-surface p-8 text-center">
                    <p className="text-sm text-muted">
                        No integrations yet. Click "Add integration" to store your first one.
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
                                                    onPress={() => void openDeleteConfirm(secret.key)}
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

            {confirmKey && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="delete-secret-title"
                >
                    <Card className="w-full max-w-lg border border-border/80 bg-surface p-6">
                        <Card.Header className="p-0 pb-3">
                            <Card.Title
                                id="delete-secret-title"
                                className="text-base font-semibold text-black"
                            >
                                Delete integration{' '}
                                <span className="font-mono text-sm">{confirmKey}</span>?
                            </Card.Title>
                            <Card.Description className="mt-1 text-sm text-muted">
                                This action cannot be undone. Workflows that reference this key
                                will start failing on their next run.
                            </Card.Description>
                        </Card.Header>

                        {confirmLoading && (
                            <p className="py-3 text-sm uppercase tracking-[0.14em] text-muted">
                                Checking for usages...
                            </p>
                        )}

                        {!confirmLoading && confirmError && (
                            <div className="my-3">
                                <ThemedAlert
                                    status="warning"
                                    title="Usage check failed"
                                    description={confirmError}
                                />
                            </div>
                        )}

                        {!confirmLoading && confirmUsages && confirmUsages.length > 0 && (
                            <div className="my-3">
                                <ThemedAlert
                                    status="warning"
                                    title={`Used by ${confirmUsages.length} workflow${confirmUsages.length === 1 ? '' : 's'}`}
                                    description="Deleting will break these workflows:"
                                />
                                <ul className="mt-3 max-h-56 space-y-2 overflow-y-auto rounded-md border border-border/60 bg-background p-3 text-sm">
                                    {confirmUsages.map((usage) => (
                                        <li key={usage.versionId} className="flex flex-col gap-1">
                                            <span className="font-semibold text-black">
                                                {usage.workflowName}{' '}
                                                <span className="text-xs font-normal text-muted">
                                                    v{usage.version}
                                                </span>
                                            </span>
                                            <ul className="ml-4 list-disc space-y-0.5 text-xs text-muted">
                                                {usage.steps.map((step) => (
                                                    <li key={`${usage.versionId}-${step.stepId}`}>
                                                        <span className="font-mono">
                                                            {step.stepId}
                                                        </span>{' '}
                                                        ({step.stepName}) — {step.reason}
                                                    </li>
                                                ))}
                                            </ul>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}

                        {!confirmLoading &&
                            confirmUsages &&
                            confirmUsages.length === 0 &&
                            !confirmError && (
                                <p className="my-3 text-sm text-muted">
                                    No published workflows currently reference this key.
                                </p>
                            )}

                        <div className="flex justify-end gap-3 pt-2">
                            <Button
                                type="button"
                                variant="outline"
                                onPress={closeDeleteConfirm}
                                isDisabled={deletingId === confirmKey}
                            >
                                Cancel
                            </Button>
                            <Button
                                type="button"
                                variant="primary"
                                isLoading={deletingId === confirmKey}
                                isDisabled={confirmLoading || deletingId === confirmKey}
                                onPress={() => void handleConfirmedDelete()}
                            >
                                Delete
                            </Button>
                        </div>
                    </Card>
                </div>
            )}
        </div>
    );
}
