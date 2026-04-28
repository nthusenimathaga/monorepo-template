import { Handle, Position, type NodeProps } from 'reactflow'
import { STEP_TYPE_LABELS, type StepType } from '#/features/workflows/lib/dag-draft'

type BuilderNodeData = {
    stepId: string
    label: string
    stepType: StepType
    hasErrors: boolean
}

export function BuilderNode({ data, selected }: NodeProps<BuilderNodeData>) {
    return (
        <div
            className={`min-w-[210px] rounded-xl border bg-surface px-3 py-2 shadow-sm transition ${selected
                    ? 'border-primary ring-2 ring-primary/25'
                    : data.hasErrors
                        ? 'border-danger/70'
                        : 'border-border/80'
                }`}
        >
            <Handle type="target" position={Position.Left} className="!h-2.5 !w-2.5 !border-none !bg-primary/80" />
            <Handle type="source" position={Position.Right} className="!h-2.5 !w-2.5 !border-none !bg-primary/80" />
            <p className="truncate text-sm font-semibold text-foreground">{data.label || 'Untitled step'}</p>
            <div className="mt-1 flex items-center justify-between gap-2">
                <span className="rounded-full border border-border/70 bg-background px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                    {STEP_TYPE_LABELS[data.stepType]}
                </span>
                {data.hasErrors ? (
                    <span className="text-[11px] font-semibold text-danger">Validation error</span>
                ) : null}
            </div>
            <p className="mt-1 truncate text-[11px] text-muted">{data.stepId}</p>
        </div>
    )
}
