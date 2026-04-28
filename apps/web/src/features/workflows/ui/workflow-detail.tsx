import { useMemo, useRef, useState } from 'react'
import { Button, Card } from '@heroui/react'
import { useNavigate } from '@tanstack/react-router'
import { apiClient } from '#/lib/api/core/client'
import { getApiErrorMessage } from '#/lib/api/core/errors'
import type { WorkflowVersion } from '#/lib/api/types/contracts'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import { usePermissions } from '#/features/auth/model/use-permissions'
import { Breadcrumbs } from '#/components/breadcrumbs'
import { useWorkflow } from '../model/use-workflow'
import { TriggersList } from './triggers-list'
import { exportDagToJson, importDagFromJson } from '../lib/dag-io'

function versionTone(status: string) {
    if (status === 'published')
        return 'bg-success/10 text-success border-success/25'
    return 'bg-muted/15 text-muted border-border'
}

function versionLabel(status: string) {
    if (status === 'published') return 'Active'
    return status
}

export function WorkflowDetail({ workflowId }: { workflowId: string }) {
    const navigate = useNavigate()
    const { workflow, versions, loading, error, refetch } =
        useWorkflow(workflowId)
    const { has } = usePermissions()
    const canCreateVersion = has('workflows:create')
    const canTrigger = has('workflows:trigger')
    const canActivate = has('workflows:publish')

    const [actionError, setActionError] = useState<string | null>(null)
    const [triggeredRunId, setTriggeredRunId] = useState<string | null>(null)
    const [triggering, setTriggering] = useState(false)
    const [activating, setActivating] = useState(false)
    const [activatingVersionId, setActivatingVersionId] = useState<string | null>(
        null,
    )
    const [importing, setImporting] = useState(false)
    const [importNotice, setImportNotice] = useState<string | null>(null)
    const fileInputRef = useRef<HTMLInputElement>(null)

    const latestDraft = useMemo<WorkflowVersion | null>(() => {
        const drafts = versions.filter((version) => version.status === 'draft')
        if (drafts.length === 0) {
            return null
        }

        return drafts.sort((a, b) => b.version - a.version)[0] ?? null
    }, [versions])

    const sortedVersions = useMemo(
        () => [...versions].sort((a, b) => b.version - a.version),
        [versions],
    )

    const latestVersion = sortedVersions[0] ?? null

    const exportLatestDag = () => {
        setActionError(null)
        setImportNotice(null)
        if (!latestVersion) {
            setActionError('No version available to export.')
            return
        }
        try {
            const json = exportDagToJson(latestVersion.dag)
            const blob = new Blob([json], { type: 'application/json' })
            const url = URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = url
            link.download = `${workflow?.name ?? 'workflow'}-v${latestVersion.version}.json`
            document.body.appendChild(link)
            link.click()
            document.body.removeChild(link)
            URL.revokeObjectURL(url)
        } catch (err) {
            setActionError(
                err instanceof Error ? err.message : 'Unable to export DAG.',
            )
        }
    }

    const handleImportFile = async (file: File) => {
        setActionError(null)
        setImportNotice(null)
        setImporting(true)
        try {
            const text = await file.text()
            const result = importDagFromJson(text)
            if (!result.ok) {
                setActionError(`Import failed: ${result.error}`)
                return
            }
            await apiClient.createVersion(workflowId, result.dag)
            setImportNotice('Imported DAG as a new draft version.')
            await refetch()
        } catch (err) {
            setActionError(getApiErrorMessage(err, 'Unable to import DAG right now.'))
        } finally {
            setImporting(false)
            if (fileInputRef.current) fileInputRef.current.value = ''
        }
    }

    const triggerLatest = async () => {
        setActionError(null)
        setTriggeredRunId(null)
        setTriggering(true)

        try {
            const result = await apiClient.triggerWorkflow(workflowId, {})
            if (!result.runId) {
                setActionError('Workflow trigger response was missing a run id.')
                return
            }
            setTriggeredRunId(result.runId)
            // Auto-navigate to the run trace; the run detail page polls until complete.
            void navigate({
                to: '/activity/$runId',
                params: { runId: result.runId },
                search: { automationId: workflowId },
            })
        } catch (error) {
            setActionError(
                getApiErrorMessage(error, 'Unable to run this automation right now.'),
            )
        } finally {
            setTriggering(false)
        }
    }

    const activateLatestDraft = async () => {
        if (!latestDraft) {
            setActionError('No draft version available to activate.')
            return
        }

        setActionError(null)
        setActivating(true)

        try {
            await apiClient.publishVersion(latestDraft.id)
            await refetch()
        } catch (error) {
            setActionError(
                getApiErrorMessage(
                    error,
                    'Unable to activate the latest draft right now.',
                ),
            )
        } finally {
            setActivating(false)
        }
    }

    const activateVersion = async (versionId: string) => {
        setActionError(null)
        setActivatingVersionId(versionId)
        try {
            await apiClient.publishVersion(versionId)
            await refetch()
        } catch (error) {
            setActionError(
                getApiErrorMessage(error, 'Unable to activate version right now.'),
            )
        } finally {
            setActivatingVersionId(null)
        }
    }

    if (loading) {
        return (
            <div className="mx-auto w-full max-w-5xl">
                <p className="text-sm uppercase tracking-[0.14em] text-muted">
                    Loading workflow detail...
                </p>
            </div>
        )
    }

    if (error || !workflow) {
        return (
            <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
                <ThemedAlert
                    status="danger"
                    title="Automation unavailable"
                    description={error ?? 'Automation not found.'}
                />
                <Button
                    variant="outline"
                    className="w-fit"
                    onPress={() => void navigate({ to: '/automations' })}
                >
                    Back to automations
                </Button>
            </div>
        )
    }

    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            <Breadcrumbs
                items={[
                    { label: 'Automations', to: '/automations' },
                    { label: workflow.name },
                ]}
            />
            <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                <Card.Header className="flex flex-col gap-2 p-0">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <Card.Title className="font-display text-3xl font-extrabold text-black">
                            {workflow.name}
                        </Card.Title>
                        <span className="inline-flex rounded-full border border-border bg-muted/15 px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-muted">
                            {workflow.status}
                        </span>
                    </div>
                    <Card.Description className="text-sm text-muted">
                        {workflow.description || 'No description yet.'}
                    </Card.Description>
                </Card.Header>
                <Card.Content className="mt-5 flex flex-wrap gap-3 p-0">
                    {canCreateVersion ? (
                        <Button
                            variant="primary"
                            onPress={() =>
                                void navigate({
                                    to: '/automations/$automationId/versions/new',
                                    params: { automationId: workflowId },
                                })
                            }
                        >
                            Create version
                        </Button>
                    ) : null}
                    {canTrigger ? (
                        <Button
                            variant="primary"
                            onPress={() => void triggerLatest()}
                            isDisabled={triggering}
                        >
                            {triggering ? 'Running...' : 'Run now'}
                        </Button>
                    ) : null}
                    <Button
                        variant="outline"
                        onPress={() =>
                            void navigate({
                                to: '/activity',
                                search: { automationId: workflowId },
                            })
                        }
                    >
                        View activity
                    </Button>
                    {canActivate ? (
                        <Button
                            variant="outline"
                            onPress={() => void activateLatestDraft()}
                            isDisabled={!latestDraft || activating}
                        >
                            {activating ? 'Activating...' : 'Activate this version'}
                        </Button>
                    ) : null}
                    <Button
                        variant="outline"
                        onPress={() => exportLatestDag()}
                        isDisabled={!latestVersion}
                    >
                        Export JSON
                    </Button>
                    {canCreateVersion ? (
                        <>
                            <Button
                                variant="outline"
                                onPress={() => fileInputRef.current?.click()}
                                isDisabled={importing}
                            >
                                {importing ? 'Importing...' : 'Import JSON'}
                            </Button>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept="application/json,.json"
                                className="hidden"
                                onChange={(event) => {
                                    const file = event.target.files?.[0]
                                    if (file) void handleImportFile(file)
                                }}
                            />
                        </>
                    ) : null}
                    <Button
                        variant="outline"
                        onPress={() => void navigate({ to: '/automations' })}
                    >
                        Back to list
                    </Button>
                </Card.Content>
            </Card>

            {triggeredRunId ? (
                <ThemedAlert
                    status="success"
                    title="Automation started"
                    description={`Navigating to run ${triggeredRunId}…`}
                />
            ) : null}
            {importNotice ? (
                <ThemedAlert
                    status="success"
                    title="Import successful"
                    description={importNotice}
                />
            ) : null}
            {actionError ? (
                <ThemedAlert
                    status="danger"
                    title="Action failed"
                    description={actionError}
                />
            ) : null}

            <TriggersList workflowId={workflowId} />

            <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                <Card.Header className="p-0">
                    <Card.Title className="text-xl font-bold text-foreground">
                        Versions
                    </Card.Title>
                </Card.Header>
                <Card.Content className="mt-4 p-0">
                    {sortedVersions.length === 0 ? (
                        <p className="text-sm text-muted">No versions created yet.</p>
                    ) : (
                        <ul className="space-y-3">
                            {sortedVersions.map((version) => (
                                <li
                                    key={version.id}
                                    className="rounded-xl border border-border/80 bg-background p-4"
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                        <div className="space-y-1">
                                            <p className="text-sm font-semibold text-foreground">
                                                Version {version.version}
                                            </p>
                                            <p className="text-xs text-muted">
                                                Created {new Date(version.createdAt).toLocaleString()}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span
                                                className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] ${versionTone(version.status)}`}
                                            >
                                                {versionLabel(version.status)}
                                            </span>
                                            {version.status === 'draft' && canActivate ? (
                                                <Button
                                                    variant="outline"
                                                    isLoading={activatingVersionId === version.id}
                                                    isDisabled={
                                                        activating || activatingVersionId !== null
                                                    }
                                                    onPress={() => void activateVersion(version.id)}
                                                >
                                                    {activatingVersionId === version.id
                                                        ? 'Activating...'
                                                        : 'Activate'}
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
        </div>
    )
}
