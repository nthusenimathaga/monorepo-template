import { MarkerType, type Edge, type Node } from 'reactflow'
import {
    emptyStepDraft,
    type StepDraft,
    type StepType,
} from '#/features/workflows/lib/dag-draft'

export interface BuilderNodeData {
    stepId: string
    label: string
    stepType: StepType
    hasErrors: boolean
}

export interface BuilderEdgeData {
    sourceStepId: string
    onAddAfter: (stepId: string) => void
}

function computeDepth(stepId: string, stepsById: Map<string, StepDraft>, cache: Map<string, number>): number {
    const cached = cache.get(stepId)
    if (cached !== undefined) return cached

    const step = stepsById.get(stepId)
    if (!step || step.dependsOn.length === 0) {
        cache.set(stepId, 0)
        return 0
    }

    const depth =
        Math.max(
            ...step.dependsOn.map((dependencyId) =>
                computeDepth(dependencyId, stepsById, cache),
            ),
        ) + 1

    cache.set(stepId, depth)
    return depth
}

export function buildBuilderGraph(
    steps: StepDraft[],
    stepIdsWithErrors: ReadonlySet<string>,
    onAddAfter: (stepId: string) => void,
): {
    nodes: Node<BuilderNodeData>[]
    edges: Edge<BuilderEdgeData>[]
} {
    const stepsById = new Map(steps.map((step) => [step.id, step]))
    const depthCache = new Map<string, number>()
    const rowCounts = new Map<number, number>()

    const nodes: Node<BuilderNodeData>[] = steps.map((step) => {
        const depth = computeDepth(step.id, stepsById, depthCache)
        const row = rowCounts.get(depth) ?? 0
        rowCounts.set(depth, row + 1)

        return {
            id: step.id,
            position: { x: depth * 280, y: row * 140 },
            type: 'builderNode',
            data: {
                stepId: step.id,
                label: step.name,
                stepType: step.type,
                hasErrors: stepIdsWithErrors.has(step.id),
            },
        }
    })

    const edges: Edge<BuilderEdgeData>[] = []

    for (const step of steps) {
        for (const sourceId of step.dependsOn) {
            edges.push({
                id: `edge:${sourceId}->${step.id}`,
                source: sourceId,
                target: step.id,
                type: 'addStepEdge',
                markerEnd: { type: MarkerType.ArrowClosed },
                data: {
                    sourceStepId: sourceId,
                    onAddAfter,
                },
            })
        }
    }

    return { nodes, edges }
}

export function insertStepAfter(
    steps: StepDraft[],
    type: StepType,
    afterStepId: string | null,
): { nextSteps: StepDraft[]; createdStepId: string } {
    const nextStep = emptyStepDraft(type, steps.map((step) => step.id))

    if (!afterStepId) {
        return {
            nextSteps: [...steps, nextStep],
            createdStepId: nextStep.id,
        }
    }

    const insertAt = steps.findIndex((step) => step.id === afterStepId)
    if (insertAt < 0) {
        return {
            nextSteps: [...steps, nextStep],
            createdStepId: nextStep.id,
        }
    }

    nextStep.dependsOn = [afterStepId]

    return {
        nextSteps: [
            ...steps.slice(0, insertAt + 1),
            nextStep,
            ...steps.slice(insertAt + 1),
        ],
        createdStepId: nextStep.id,
    }
}
