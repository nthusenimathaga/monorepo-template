import { useMemo, useState } from 'react'
import { Button, Card, Input, ListBox, Modal, Select } from '@heroui/react'
import { useNavigate } from '@tanstack/react-router'
import { Plus, RefreshCw } from 'lucide-react'
import { Skeleton } from '#/components/skeleton'
import { ThemedAlert } from '#/features/auth/ui/themed-alert'
import { usePermissions } from '#/features/auth/model/use-permissions'
import { apiClient } from '#/lib/api/core/client'
import { getApiErrorMessage } from '#/lib/api/core/errors'
import type { Workflow } from '#/lib/api/types/contracts'
import { useWorkflows } from '#/features/workflows/model/use-workflows'
import { AutomationsGrid } from './automations-grid'
import { useAutomationRunSummaries } from '../model/use-automation-run-summaries'

type StatusFilter = 'all' | Workflow['status']
type SortMode = 'last-run' | 'updated' | 'name'

function statusMatches(workflow: Workflow, statusFilter: StatusFilter) {
    return statusFilter === 'all' || workflow.status === statusFilter
}

function sortableRunTime(workflow: Workflow, summaries: ReturnType<typeof useAutomationRunSummaries>['summaries']) {
    const latestRun = summaries[workflow.id]?.latestRun
    return latestRun?.startedAt ?? latestRun?.createdAt ?? workflow.updatedAt
}

export function AutomationsListPage() {
    const navigate = useNavigate()
    const { has } = usePermissions()
    const { workflows, loading, loadingMore, error, hasMore, refetch, loadMore } = useWorkflows()
    const runSummaries = useAutomationRunSummaries(workflows)

    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
    const [sortMode, setSortMode] = useState<SortMode>('last-run')
    const [createModalOpen, setCreateModalOpen] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [busyWorkflowId, setBusyWorkflowId] = useState<string | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)

    const canCreate = has('workflows:create')
    const canRun = has('workflows:trigger')
    const canDelete = has('workflows:delete')

    const filteredWorkflows = useMemo(() => {
        return [...workflows]
            .filter((workflow) => statusMatches(workflow, statusFilter))
            .sort((left, right) => {
                if (sortMode === 'name') return left.name.localeCompare(right.name)
                if (sortMode === 'updated') return right.updatedAt.localeCompare(left.updatedAt)
                return sortableRunTime(right, runSummaries.summaries).localeCompare(
                    sortableRunTime(left, runSummaries.summaries),
                )
            })
    }, [runSummaries.summaries, sortMode, statusFilter, workflows])

    const counts = useMemo(
        () => ({
            total: workflows.length,
            active: workflows.filter((workflow) => workflow.status === 'active').length,
            draft: workflows.filter((workflow) => workflow.status === 'draft').length,
            paused: workflows.filter((workflow) => workflow.status === 'archived').length,
        }),
        [workflows],
    )

    const resetCreateForm = () => {
        setName('')
        setDescription('')
    }

    const createAutomation = async () => {
        if (!name.trim()) {
            setActionError('Automation name is required.')
            return false
        }

        setSubmitting(true)
        setActionError(null)

        try {
            await apiClient.createWorkflow({
                name: name.trim(),
                description: description.trim() || undefined,
            })
            resetCreateForm()
            await refetch()
            return true
        } catch (error) {
            setActionError(getApiErrorMessage(error, 'Unable to create automation right now.'))
            return false
        } finally {
            setSubmitting(false)
        }
    }

    const openAutomation = (workflow: Workflow) => {
        void navigate({
            to: '/automations/$automationId',
            params: { automationId: workflow.id },
        })
    }

    const runAutomation = async (workflow: Workflow) => {
        setActionError(null)
        setBusyWorkflowId(workflow.id)
        try {
            const result = await apiClient.triggerWorkflow(workflow.id, {})
            await runSummaries.refetch()
            void navigate({
                to: '/activity/$runId',
                params: { runId: result.runId },
                search: { automationId: workflow.id },
            })
        } catch (error) {
            setActionError(getApiErrorMessage(error, 'Unable to run this automation right now.'))
        } finally {
            setBusyWorkflowId(null)
        }
    }

    const duplicateAutomation = async (workflow: Workflow) => {
        setActionError(null)
        setBusyWorkflowId(workflow.id)
        try {
            await apiClient.createWorkflow({
                name: `${workflow.name} copy`,
                description: workflow.description,
            })
            await refetch()
        } catch (error) {
            setActionError(getApiErrorMessage(error, 'Unable to duplicate automation right now.'))
        } finally {
            setBusyWorkflowId(null)
        }
    }

    const deleteAutomation = async (workflow: Workflow) => {
        setActionError(null)
        setBusyWorkflowId(workflow.id)
        try {
            await apiClient.deleteWorkflow(workflow.id)
            await refetch()
        } catch (error) {
            setActionError(getApiErrorMessage(error, 'Unable to delete automation right now.'))
        } finally {
            setBusyWorkflowId(null)
        }
    }

    return (
        <div className="flex w-full flex-col gap-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                    <h1 className="font-display text-3xl font-extrabold text-black">Automations</h1>
                    <p className="mt-1 text-sm text-muted">
                        Create, scan, and run tenant automations from one workspace.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Select
                        aria-label="Filter automations by status"
                        variant="secondary"
                        value={statusFilter}
                        onChange={(value) => setStatusFilter(String(value) as StatusFilter)}
                        className="w-[190px]"
                    >
                        <Select.Trigger className="h-10 border border-border/90 bg-surface px-3 text-sm font-medium text-foreground">
                            <Select.Value />
                            <Select.Indicator />
                        </Select.Trigger>
                        <Select.Popover>
                            <ListBox>
                                <ListBox.Item id="all" textValue="All statuses">
                                    All statuses
                                </ListBox.Item>
                                <ListBox.Item id="active" textValue="Active">
                                    Active
                                </ListBox.Item>
                                <ListBox.Item id="draft" textValue="Draft">
                                    Draft
                                </ListBox.Item>
                                <ListBox.Item id="archived" textValue="Paused">
                                    Paused
                                </ListBox.Item>
                            </ListBox>
                        </Select.Popover>
                    </Select>

                    <Select
                        aria-label="Sort automations"
                        variant="secondary"
                        value={sortMode}
                        onChange={(value) => setSortMode(String(value) as SortMode)}
                        className="w-[190px]"
                    >
                        <Select.Trigger className="h-10 border border-border/90 bg-surface px-3 text-sm font-medium text-foreground">
                            <Select.Value />
                            <Select.Indicator />
                        </Select.Trigger>
                        <Select.Popover>
                            <ListBox>
                                <ListBox.Item id="last-run" textValue="Sort: Last run">
                                    Sort: Last run
                                </ListBox.Item>
                                <ListBox.Item id="updated" textValue="Sort: Updated">
                                    Sort: Updated
                                </ListBox.Item>
                                <ListBox.Item id="name" textValue="Sort: Name">
                                    Sort: Name
                                </ListBox.Item>
                            </ListBox>
                        </Select.Popover>
                    </Select>

                    <Button
                        variant="outline"
                        onPress={() => {
                            void refetch()
                            void runSummaries.refetch()
                        }}
                        isDisabled={loading || runSummaries.loading}
                    >
                        <RefreshCw size={16} />
                        Refresh
                    </Button>

                    <Button
                        variant="primary"
                        className="h-10"
                        isDisabled={!canCreate}
                        onPress={() => {
                            setActionError(null)
                            setCreateModalOpen(true)
                        }}
                    >
                        <Plus size={16} />
                        New automation
                    </Button>
                </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
                <div className="border border-border/80 bg-surface p-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">Total</p>
                    <p className="mt-1 text-2xl font-bold text-black">{counts.total}</p>
                </div>
                <div className="border border-border/80 bg-surface p-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">Active</p>
                    <p className="mt-1 text-2xl font-bold text-black">{counts.active}</p>
                </div>
                <div className="border border-border/80 bg-surface p-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">Draft</p>
                    <p className="mt-1 text-2xl font-bold text-black">{counts.draft}</p>
                </div>
                <div className="border border-border/80 bg-surface p-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted">Paused</p>
                    <p className="mt-1 text-2xl font-bold text-black">{counts.paused}</p>
                </div>
            </div>

            {actionError ? <ThemedAlert status="danger" title="Action failed" description={actionError} /> : null}
            {error ? <ThemedAlert status="danger" title="Load failed" description={error} /> : null}
            {runSummaries.error ? (
                <ThemedAlert status="warning" title="Activity partially loaded" description={runSummaries.error} />
            ) : null}

            {loading ? (
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 6 }).map((_, i) => (
                        <Skeleton key={i} className="h-44" />
                    ))}
                </div>
            ) : filteredWorkflows.length === 0 ? (
                <Card className="border border-border/80 bg-surface p-8 text-center">
                    <Card.Title className="text-base font-semibold text-black">
                        No automations found
                    </Card.Title>
                    <Card.Description className="mt-2 text-sm text-muted">
                        Adjust the filters or create a new automation above.
                    </Card.Description>
                </Card>
            ) : (
                <AutomationsGrid
                    workflows={filteredWorkflows}
                    summaries={runSummaries.summaries}
                    busyWorkflowId={busyWorkflowId}
                    canRun={canRun}
                    canDuplicate={canCreate}
                    canDelete={canDelete}
                    onOpen={openAutomation}
                    onRun={(workflow) => void runAutomation(workflow)}
                    onDuplicate={(workflow) => void duplicateAutomation(workflow)}
                    onDelete={(workflow) => void deleteAutomation(workflow)}
                />
            )}

            {hasMore && !loading ? (
                <div className="flex justify-center pt-2">
                    <Button variant="outline" onPress={() => void loadMore()} isDisabled={loadingMore}>
                        {loadingMore ? 'Loading...' : 'Load more'}
                    </Button>
                </div>
            ) : null}

            <Modal>
                <Modal.Backdrop isOpen={createModalOpen} onOpenChange={setCreateModalOpen} variant="blur">
                    <Modal.Container size="md" scroll="inside">
                        <Modal.Dialog aria-label="Create automation">
                            <Modal.CloseTrigger />
                            <Modal.Header>
                                <div>
                                    <Modal.Heading>New automation</Modal.Heading>
                                    <p className="mt-1 text-sm text-muted">
                                        Create a new automation with a name and optional description.
                                    </p>
                                </div>
                            </Modal.Header>
                            <Modal.Body className="relative overflow-visible space-y-3">
                                <Input
                                    aria-label="Automation name"
                                    className="h-11 w-full border-border/90 bg-background"
                                    placeholder="Weekly Intake Review"
                                    value={name}
                                    onChange={(event) => {
                                        setName(event.target.value)
                                        setActionError(null)
                                    }}
                                />
                                <Input
                                    aria-label="Automation description"
                                    className="h-11 w-full border-border/90 bg-background"
                                    placeholder="Processes new intake submissions"
                                    value={description}
                                    onChange={(event) => {
                                        setDescription(event.target.value)
                                        setActionError(null)
                                    }}
                                />
                            </Modal.Body>
                            <Modal.Footer>
                                <Button variant="secondary" slot="close">
                                    Cancel
                                </Button>
                                <Button
                                    isDisabled={submitting || !name.trim()}
                                    isPending={submitting}
                                    onPress={async () => {
                                        const created = await createAutomation()
                                        if (created) setCreateModalOpen(false)
                                    }}
                                >
                                    Create automation
                                </Button>
                            </Modal.Footer>
                        </Modal.Dialog>
                    </Modal.Container>
                </Modal.Backdrop>
            </Modal>
        </div>
    )
}
