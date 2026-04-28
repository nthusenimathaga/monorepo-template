import { Button, Card } from '@heroui/react'
import {
    ADDABLE_STEP_TYPES,
    STEP_TYPE_LABELS,
    type StepType,
} from '#/features/workflows/lib/dag-draft'

export function NodeTypePicker({
    open,
    onClose,
    onSelect,
}: {
    open: boolean
    onClose: () => void
    onSelect: (type: StepType) => void
}) {
    if (!open) return null

    return (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
            <Card
                className="w-full max-w-2xl border border-border/80 bg-surface p-5"
                onClick={(event) => event.stopPropagation()}
            >
                <Card.Header className="flex items-center justify-between p-0">
                    <Card.Title className="text-lg font-bold text-foreground">Add step</Card.Title>
                    <Button variant="outline" onPress={onClose}>
                        Close
                    </Button>
                </Card.Header>
                <Card.Content className="mt-4 grid grid-cols-1 gap-2 p-0 sm:grid-cols-2">
                    {ADDABLE_STEP_TYPES.map((type) => (
                        <button
                            key={type}
                            type="button"
                            onClick={() => onSelect(type)}
                            className="rounded-xl border border-border/80 bg-background px-3 py-2 text-left text-sm font-medium text-foreground transition hover:border-primary/50 hover:bg-primary/5"
                        >
                            {STEP_TYPE_LABELS[type]}
                        </button>
                    ))}
                </Card.Content>
            </Card>
        </div>
    )
}
