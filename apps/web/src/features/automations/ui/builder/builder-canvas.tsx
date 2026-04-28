import {
    Background,
    BaseEdge,
    Controls,
    EdgeLabelRenderer,
    MiniMap,
    ReactFlow,
    getBezierPath,
    type EdgeProps,
} from 'reactflow'
import type { StepDraft } from '#/features/workflows/lib/dag-draft'
import { buildBuilderGraph, type BuilderEdgeData } from '../../lib/canvas-utils'
import { BuilderNode } from './builder-node'

function AddStepEdge({
    id,
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    data,
}: EdgeProps<BuilderEdgeData>) {
    const [path, labelX, labelY] = getBezierPath({
        sourceX,
        sourceY,
        sourcePosition,
        targetX,
        targetY,
        targetPosition,
    })

    return (
        <>
            <BaseEdge id={id} path={path} />
            <EdgeLabelRenderer>
                <button
                    type="button"
                    className="nodrag nopan absolute size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border border-border bg-surface text-xs font-semibold text-foreground shadow hover:border-primary/50 hover:text-primary"
                    style={{ transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)` }}
                    onClick={() => data?.onAddAfter(data.sourceStepId)}
                >
                    +
                </button>
            </EdgeLabelRenderer>
        </>
    )
}

export function BuilderCanvas({
    steps,
    selectedStepId,
    stepIdsWithErrors,
    onSelectStep,
    onOpenPicker,
}: {
    steps: StepDraft[]
    selectedStepId: string | null
    stepIdsWithErrors: ReadonlySet<string>
    onSelectStep: (stepId: string) => void
    onOpenPicker: (afterStepId: string | null) => void
}) {
    const { nodes, edges } = buildBuilderGraph(steps, stepIdsWithErrors, (stepId) => {
        onOpenPicker(stepId)
    })

    return (
        <div className="h-[620px] w-full rounded-2xl border border-border/80 bg-background">
            <ReactFlow
                nodes={nodes.map((node) => ({ ...node, selected: node.id === selectedStepId }))}
                edges={edges}
                nodeTypes={{ builderNode: BuilderNode }}
                edgeTypes={{ addStepEdge: AddStepEdge }}
                fitView
                fitViewOptions={{ maxZoom: 1.15, padding: 0.2 }}
                onNodeClick={(_event, node) => onSelectStep(node.id)}
                className="rounded-2xl"
            >
                <Background gap={18} size={1} />
                <MiniMap pannable zoomable nodeStrokeWidth={3} />
                <Controls showInteractive={false} />
            </ReactFlow>
            <div className="pointer-events-none relative -mt-14 flex justify-end px-3 pb-3">
                <button
                    type="button"
                    className="pointer-events-auto rounded-full border border-border/80 bg-surface px-3 py-1.5 text-sm font-semibold text-foreground shadow transition hover:border-primary/50 hover:text-primary"
                    onClick={() => onOpenPicker(selectedStepId)}
                >
                    + Add step
                </button>
            </div>
        </div>
    )
}
