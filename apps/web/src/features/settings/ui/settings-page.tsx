import { useState } from 'react';
import { Button, Card, Modal } from '@heroui/react';
import { apiClient } from '#/lib/api/core/client';
import { ThemedAlert } from '#/features/auth/ui/themed-alert';
import { usePermissions } from '#/features/auth/model/use-permissions';
import type { WhatsappProvider } from '#/lib/api/types/contracts';
import { useWhatsappNumbers } from '../model/use-whatsapp-numbers';
import { useTenantSettings } from '../model/use-tenant-settings';

function formatDate(iso: string | null): string {
    if (!iso) return '—';
    try {
        return new Date(iso).toLocaleDateString();
    } catch {
        return iso;
    }
}

export function SettingsPage() {
    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="font-display text-3xl font-extrabold text-black">Tenant settings</h1>
                    <p className="mt-1 text-sm text-muted">
                        WhatsApp numbers, messaging limits, and webhook endpoints for this tenant.
                    </p>
                </div>
            </div>

            <WhatsappNumbersSection />
            <RateLimitsSection />
            <IntegrationsSection />
        </div>
    );
}

// ---------------------------------------------------------------------------
// WhatsApp numbers
// ---------------------------------------------------------------------------

function WhatsappNumbersSection() {
    const { numbers, loading, error, refetch } = useWhatsappNumbers();
    const { has } = usePermissions();
    const canWrite = has('tenant:settings:write');

    const [showForm, setShowForm] = useState(false);
    const [provider, setProvider] = useState<WhatsappProvider>('cloud_api');
    const [phoneNumberId, setPhoneNumberId] = useState('');
    const [wabaId, setWabaId] = useState('');
    const [displayNumber, setDisplayNumber] = useState('');
    const [verifiedName, setVerifiedName] = useState('');
    const [formError, setFormError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    const [deleteError, setDeleteError] = useState<string | null>(null);
    const [deletingId, setDeletingId] = useState<string | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<{ id: string; phoneNumberId: string } | null>(null);

    const resetForm = () => {
        setProvider('cloud_api');
        setPhoneNumberId('');
        setWabaId('');
        setDisplayNumber('');
        setVerifiedName('');
        setFormError(null);
    };

    const handleAdd = async (e: React.FormEvent) => {
        e.preventDefault();
        setFormError(null);
        setSubmitting(true);
        try {
            await apiClient.addWhatsappNumber({
                provider,
                phoneNumberId: phoneNumberId.trim(),
                wabaId: wabaId.trim() || undefined,
                displayNumber: displayNumber.trim() || undefined,
                verifiedName: verifiedName.trim() || undefined,
            });
            resetForm();
            setShowForm(false);
            await refetch();
        } catch (err) {
            const message =
                err && typeof err === 'object' && 'message' in err && typeof err.message === 'string'
                    ? err.message
                    : 'Unable to add WhatsApp number. Please try again.';
            setFormError(message);
        } finally {
            setSubmitting(false);
        }
    };

    const handleDelete = async (id: string) => {
        setDeleteError(null);
        setDeletingId(id);
        try {
            await apiClient.deleteWhatsappNumber(id);
            await refetch();
        } catch {
            setDeleteError('Unable to delete this WhatsApp number. Please try again.');
        } finally {
            setDeletingId(null);
        }
    };

    const confirmDelete = async () => {
        if (!deleteTarget) return;
        await handleDelete(deleteTarget.id);
        setDeleteTarget(null);
    };

    return (
        <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="font-display text-xl font-bold text-black">WhatsApp numbers</h2>
                    <p className="text-sm text-muted">
                        Cloud API and Infobip phone numbers registered for this tenant. Inbound webhooks
                        use these mappings to route events to the correct tenant database.
                    </p>
                </div>
                {canWrite ? (
                    <Button
                        variant="primary"
                        onPress={() => {
                            setFormError(null);
                            setShowForm((v) => !v);
                        }}
                    >
                        {showForm ? 'Cancel' : 'Add number'}
                    </Button>
                ) : null}
            </div>

            {deleteError ? (
                <ThemedAlert status="danger" title="Delete failed" description={deleteError} />
            ) : null}

            {showForm ? (
                <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                    <Card.Header className="p-0 pb-4">
                        <Card.Title className="text-base font-semibold text-black">
                            Register WhatsApp number
                        </Card.Title>
                    </Card.Header>

                    {formError ? (
                        <div className="mb-4">
                            <ThemedAlert status="danger" title="Save failed" description={formError} />
                        </div>
                    ) : null}

                    <form onSubmit={(e) => void handleAdd(e)} className="flex flex-col gap-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="flex flex-col gap-1.5">
                                <label
                                    htmlFor="wa-provider"
                                    className="text-xs font-semibold uppercase tracking-[0.12em] text-muted"
                                >
                                    Provider <span className="text-danger">*</span>
                                </label>
                                <select
                                    id="wa-provider"
                                    value={provider}
                                    onChange={(e) => setProvider(e.target.value as WhatsappProvider)}
                                    className="rounded-lg border border-border/80 bg-background px-3 py-2 text-sm text-black focus:outline-none focus:ring-2 focus:ring-primary/40"
                                >
                                    <option value="cloud_api">Cloud API (Meta)</option>
                                    <option value="infobip">Infobip</option>
                                </select>
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label
                                    htmlFor="wa-phone-number-id"
                                    className="text-xs font-semibold uppercase tracking-[0.12em] text-muted"
                                >
                                    Phone number ID <span className="text-danger">*</span>
                                </label>
                                <input
                                    id="wa-phone-number-id"
                                    type="text"
                                    value={phoneNumberId}
                                    onChange={(e) => setPhoneNumberId(e.target.value)}
                                    placeholder="123456789012345"
                                    required
                                    className="rounded-lg border border-border/80 bg-background px-3 py-2 font-mono text-sm text-black placeholder:text-muted/50 focus:outline-none focus:ring-2 focus:ring-primary/40"
                                />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label
                                    htmlFor="wa-waba-id"
                                    className="text-xs font-semibold uppercase tracking-[0.12em] text-muted"
                                >
                                    WABA ID
                                </label>
                                <input
                                    id="wa-waba-id"
                                    type="text"
                                    value={wabaId}
                                    onChange={(e) => setWabaId(e.target.value)}
                                    placeholder="Optional"
                                    className="rounded-lg border border-border/80 bg-background px-3 py-2 font-mono text-sm text-black placeholder:text-muted/50 focus:outline-none focus:ring-2 focus:ring-primary/40"
                                />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <label
                                    htmlFor="wa-display-number"
                                    className="text-xs font-semibold uppercase tracking-[0.12em] text-muted"
                                >
                                    Display number
                                </label>
                                <input
                                    id="wa-display-number"
                                    type="text"
                                    value={displayNumber}
                                    onChange={(e) => setDisplayNumber(e.target.value)}
                                    placeholder="+27 ..."
                                    className="rounded-lg border border-border/80 bg-background px-3 py-2 text-sm text-black placeholder:text-muted/50 focus:outline-none focus:ring-2 focus:ring-primary/40"
                                />
                            </div>
                            <div className="flex flex-col gap-1.5 sm:col-span-2">
                                <label
                                    htmlFor="wa-verified-name"
                                    className="text-xs font-semibold uppercase tracking-[0.12em] text-muted"
                                >
                                    Verified name
                                </label>
                                <input
                                    id="wa-verified-name"
                                    type="text"
                                    value={verifiedName}
                                    onChange={(e) => setVerifiedName(e.target.value)}
                                    placeholder="As displayed on WhatsApp"
                                    className="rounded-lg border border-border/80 bg-background px-3 py-2 text-sm text-black placeholder:text-muted/50 focus:outline-none focus:ring-2 focus:ring-primary/40"
                                />
                            </div>
                        </div>

                        <div className="flex justify-end gap-3 pt-1">
                            <Button
                                type="submit"
                                variant="primary"
                                isLoading={submitting}
                                isDisabled={submitting || phoneNumberId.trim() === ''}
                            >
                                {submitting ? 'Saving…' : 'Save number'}
                            </Button>
                        </div>
                    </form>
                </Card>
            ) : null}

            {loading ? (
                <p className="text-sm uppercase tracking-[0.14em] text-muted">Loading WhatsApp numbers...</p>
            ) : null}

            {!loading && error ? (
                <ThemedAlert
                    status="danger"
                    title="Unable to load WhatsApp numbers"
                    description={error}
                />
            ) : null}

            {!loading && !error && numbers.length === 0 ? (
                <Card className="border border-border/80 bg-surface p-8 text-center">
                    <p className="text-sm text-muted">
                        No WhatsApp numbers registered yet. Add one to route inbound webhooks to this tenant.
                    </p>
                </Card>
            ) : null}

            {!loading && numbers.length > 0 ? (
                <Card className="border border-border/80 bg-surface">
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b border-border/60 text-left text-xs uppercase tracking-[0.12em] text-muted">
                                    <th className="px-4 py-3 font-semibold">Provider</th>
                                    <th className="px-4 py-3 font-semibold">Phone number ID</th>
                                    <th className="px-4 py-3 font-semibold">Display</th>
                                    <th className="px-4 py-3 font-semibold">Status</th>
                                    <th className="px-4 py-3 font-semibold">Last sync</th>
                                    <th className="px-4 py-3 font-semibold"></th>
                                </tr>
                            </thead>
                            <tbody>
                                {numbers.map((n) => (
                                    <tr key={n.id} className="border-b border-border/40 last:border-0">
                                        <td className="px-4 py-3 text-foreground">{n.provider}</td>
                                        <td className="px-4 py-3 font-mono text-xs text-black">
                                            {n.phoneNumberId}
                                        </td>
                                        <td className="px-4 py-3 text-muted">
                                            {n.displayNumber ?? <span className="text-muted/40">—</span>}
                                        </td>
                                        <td className="px-4 py-3 text-muted">{n.status}</td>
                                        <td className="px-4 py-3 text-muted">{formatDate(n.lastSyncAt)}</td>
                                        <td className="px-4 py-3">
                                            {canWrite ? (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    isLoading={deletingId === n.id}
                                                    isDisabled={deletingId !== null}
                                                    onPress={() =>
                                                        setDeleteTarget({
                                                            id: n.id,
                                                            phoneNumberId: n.phoneNumberId,
                                                        })
                                                    }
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
            ) : null}

            <Modal>
                <Modal.Backdrop
                    isOpen={deleteTarget !== null}
                    onOpenChange={(isOpen) => {
                        if (!isOpen) setDeleteTarget(null);
                    }}
                    variant="blur"
                >
                    <Modal.Container size="md" scroll="inside">
                        <Modal.Dialog aria-label="Delete WhatsApp number confirmation">
                            <Modal.CloseTrigger />
                            <Modal.Header>
                                <Modal.Heading>Remove WhatsApp number?</Modal.Heading>
                            </Modal.Header>
                            <Modal.Body className="relative overflow-visible">
                                <p className="text-sm text-muted">
                                    {deleteTarget
                                        ? `Remove WhatsApp number ${deleteTarget.phoneNumberId}? Inbound webhooks for this number will stop routing to this tenant.`
                                        : 'Remove this WhatsApp number?'}
                                </p>
                            </Modal.Body>
                            <Modal.Footer>
                                <Button variant="secondary" slot="close">
                                    Cancel
                                </Button>
                                <Button variant="danger" onPress={() => void confirmDelete()}>
                                    Delete
                                </Button>
                            </Modal.Footer>
                        </Modal.Dialog>
                    </Modal.Container>
                </Modal.Backdrop>
            </Modal>
        </section>
    );
}

// ---------------------------------------------------------------------------
// Rate limits + integrations
// ---------------------------------------------------------------------------

function RateLimitsSection() {
    const { rateLimits, loading, error } = useTenantSettings();

    return (
        <section className="flex flex-col gap-3">
            <div>
                <h2 className="font-display text-xl font-bold text-black">Messaging rate limits</h2>
                <p className="text-sm text-muted">
                    Outbound messaging throttles applied per (tenant, channel). Tenant-level overrides
                    are not yet available — values shown are worker defaults.
                </p>
            </div>

            {loading ? (
                <p className="text-sm uppercase tracking-[0.14em] text-muted">Loading...</p>
            ) : null}
            {error ? (
                <ThemedAlert status="danger" title="Unable to load" description={error} />
            ) : null}

            {!loading && !error && rateLimits ? (
                <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                    <div className="grid gap-4 sm:grid-cols-3">
                        <Metric label="Scope" value={rateLimits.messaging.scope} />
                        <Metric
                            label="Limit per window"
                            value={String(rateLimits.messaging.limitPerWindow)}
                        />
                        <Metric
                            label="Window"
                            value={`${Math.round(rateLimits.messaging.windowMs / 1000)}s`}
                        />
                    </div>
                    <p className="mt-4 text-xs text-muted">{rateLimits.messaging.note}</p>
                </Card>
            ) : null}
        </section>
    );
}

function IntegrationsSection() {
    const { integrations, loading, error } = useTenantSettings();

    const copy = (text: string) => {
        if (navigator.clipboard) void navigator.clipboard.writeText(text);
    };

    return (
        <section className="flex flex-col gap-3">
            <div>
                <h2 className="font-display text-xl font-bold text-black">Integrations</h2>
                <p className="text-sm text-muted">
                    Webhook URLs to paste into provider dashboards when configuring inbound delivery.
                </p>
            </div>

            {loading ? (
                <p className="text-sm uppercase tracking-[0.14em] text-muted">Loading...</p>
            ) : null}
            {error ? (
                <ThemedAlert status="danger" title="Unable to load" description={error} />
            ) : null}

            {!loading && !error && integrations ? (
                <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                    <div className="flex flex-col gap-4">
                        <Metric label="App URL" value={integrations.appUrl} />
                        <div className="h-px bg-border/60" />
                        <div className="flex flex-col gap-2">
                            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                                Cloud API
                            </p>
                            <WebhookRow
                                label="Verify URL"
                                value={integrations.whatsapp.providers.cloudApi.verifyUrl}
                                onCopy={copy}
                                disabled={!integrations.whatsapp.providers.cloudApi.enabled}
                            />
                            <WebhookRow
                                label="Events URL"
                                value={integrations.whatsapp.providers.cloudApi.eventsUrl}
                                onCopy={copy}
                                disabled={!integrations.whatsapp.providers.cloudApi.enabled}
                            />
                            <Metric
                                label="Graph version"
                                value={integrations.whatsapp.providers.cloudApi.graphVersion}
                            />
                        </div>
                        <div className="h-px bg-border/60" />
                        <div className="flex flex-col gap-2">
                            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                                Infobip
                            </p>
                            <WebhookRow
                                label="Webhook URL"
                                value={integrations.whatsapp.providers.infobip.webhookUrl}
                                onCopy={copy}
                                disabled={!integrations.whatsapp.providers.infobip.enabled}
                            />
                        </div>
                    </div>
                </Card>
            ) : null}
        </section>
    );
}

function Metric({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex flex-col gap-1">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">{label}</p>
            <p className="truncate text-sm text-foreground">{value}</p>
        </div>
    );
}

function WebhookRow({
    label,
    value,
    onCopy,
    disabled,
}: {
    label: string;
    value: string;
    onCopy: (text: string) => void;
    disabled?: boolean;
}) {
    return (
        <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                    {label}
                    {disabled ? ' (provider disabled)' : null}
                </p>
                <p className="truncate font-mono text-xs text-black">{value}</p>
            </div>
            <Button size="sm" variant="outline" onPress={() => onCopy(value)}>
                Copy
            </Button>
        </div>
    );
}
