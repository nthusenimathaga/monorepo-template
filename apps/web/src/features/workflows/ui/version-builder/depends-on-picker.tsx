import type { StepDraft } from '../../lib/dag-draft';

interface DependsOnPickerProps {
    stepId: string;
    allSteps: StepDraft[];
    selected: string[];
    onChange: (next: string[]) => void;
    disabled?: boolean;
}

/**
 * Multi-select for a step's `dependsOn` array. Excludes the step itself and
 * any step that would introduce a direct cycle (ancestor of self).
 *
 * Because cycle detection at authoring time is expensive, we only exclude the
 * step's own ID. The authoritative `dagSchema` cycle check runs on submit.
 */
export function DependsOnPicker({
    stepId,
    allSteps,
    selected,
    onChange,
    disabled,
}: DependsOnPickerProps) {
    const eligible = allSteps.filter((s) => s.id !== stepId);

    if (eligible.length === 0) {
        return (
            <p className="text-xs text-muted italic">
                No other steps available — add more steps first.
            </p>
        );
    }

    const toggle = (id: string) => {
        if (selected.includes(id)) {
            onChange(selected.filter((s) => s !== id));
        } else {
            onChange([...selected, id]);
        }
    };

    return (
        <div className="flex flex-wrap gap-2">
            {eligible.map((step) => {
                const active = selected.includes(step.id);
                return (
                    <button
                        key={step.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => toggle(step.id)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${active
                                ? 'border-primary bg-primary/10 text-primary'
                                : 'border-border/80 bg-surface text-muted hover:border-primary/50 hover:text-foreground'
                            } disabled:cursor-not-allowed disabled:opacity-50`}
                    >
                        <span
                            className={`size-1.5 rounded-full ${active ? 'bg-primary' : 'bg-muted'}`}
                        />
                        {step.id}
                        {step.name !== step.id && (
                            <span className="text-muted/70"> · {step.name}</span>
                        )}
                    </button>
                );
            })}
        </div>
    );
}
