import { Input, Label, TextField } from '@heroui/react';
import type { StepDraft } from '../../lib/dag-draft';

const CONDITION_OPERATORS = [
    { value: 'eq', label: '= equals' },
    { value: 'neq', label: '≠ not equals' },
    { value: 'gt', label: '> greater than' },
    { value: 'gte', label: '≥ greater or equal' },
    { value: 'lt', label: '< less than' },
    { value: 'lte', label: '≤ less or equal' },
    { value: 'in', label: 'in list' },
    { value: 'contains', label: 'contains' },
    { value: 'notContains', label: 'does not contain' },
    { value: 'startsWith', label: 'starts with' },
    { value: 'endsWith', label: 'ends with' },
    { value: 'exists', label: 'has a value' },
];

const NO_RIGHT_OPS = new Set(['exists']);

interface StepFormConditionProps {
    config: Record<string, unknown>;
    onChange: (config: Record<string, unknown>) => void;
    /** All steps in the DAG — used to populate branch step selectors. */
    allSteps: StepDraft[];
    stepId: string;
    issues?: Map<string, string>;
    disabled?: boolean;
}

function str(v: unknown, fallback = ''): string {
    return typeof v === 'string' ? v : fallback;
}

function strArr(v: unknown): string[] {
    return Array.isArray(v) ? (v as string[]) : [];
}

function BranchStepPicker({
    label,
    configKey,
    config,
    onChange,
    allSteps,
    selfId,
    disabled,
}: {
    label: string;
    configKey: string;
    config: Record<string, unknown>;
    onChange: (config: Record<string, unknown>) => void;
    allSteps: StepDraft[];
    selfId: string;
    disabled?: boolean;
}) {
    const selected = strArr(config[configKey]);
    const eligible = allSteps.filter((s) => s.id !== selfId);

    const toggle = (id: string) => {
        const next = selected.includes(id)
            ? selected.filter((s) => s !== id)
            : [...selected, id];
        onChange({ ...config, [configKey]: next.length > 0 ? next : undefined });
    };

    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                {label}
            </span>
            {eligible.length === 0 ? (
                <p className="text-xs text-muted italic">No other steps yet.</p>
            ) : (
                <div className="flex flex-wrap gap-2">
                    {eligible.map((step) => {
                        const active = selected.includes(step.id);
                        return (
                            <button
                                key={step.id}
                                type="button"
                                disabled={disabled}
                                onClick={() => toggle(step.id)}
                                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${active
                                        ? 'border-primary bg-primary/10 text-primary'
                                        : 'border-border/80 bg-surface text-muted hover:border-primary/40 hover:text-foreground'
                                    } disabled:cursor-not-allowed disabled:opacity-50`}
                            >
                                {step.id}
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

export function StepFormCondition({
    config,
    onChange,
    allSteps,
    stepId,
    issues,
    disabled,
}: StepFormConditionProps) {
    const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
    const operator = str(config.operator, 'exists');
    const noRight = NO_RIGHT_OPS.has(operator);
    const err = (f: string) => issues?.get(`config.${f}`);

    return (
        <div className="flex flex-col gap-4">
            {/* Left path */}
            <TextField isDisabled={disabled} isInvalid={Boolean(err('leftPath'))}>
                <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Left value path <span className="text-danger">*</span>
                </Label>
                <Input
                    className="border-border/90 bg-surface font-mono"
                    placeholder="trigger.status"
                    value={str(config.leftPath, 'trigger')}
                    onChange={(e) => set('leftPath', e.target.value)}
                />
                <p className="mt-0.5 text-xs text-muted">
                    Dot-separated path into the workflow context (e.g.{' '}
                    <code className="text-foreground">fetch_customers.records.0.status</code>)
                </p>
                {err('leftPath') && (
                    <p className="mt-0.5 text-xs text-danger">{err('leftPath')}</p>
                )}
            </TextField>

            {/* Operator */}
            <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Operator
                </label>
                <select
                    disabled={disabled}
                    className="h-10 rounded-lg border border-border/90 bg-surface px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                    value={operator}
                    onChange={(e) => set('operator', e.target.value)}
                >
                    {CONDITION_OPERATORS.map(({ value, label }) => (
                        <option key={value} value={value}>
                            {label}
                        </option>
                    ))}
                </select>
            </div>

            {/* Right value */}
            {!noRight && (
                <TextField isDisabled={disabled}>
                    <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Right value
                    </Label>
                    <Input
                        className="border-border/90 bg-surface"
                        placeholder="active"
                        value={str(config.right !== undefined ? String(config.right) : '')}
                        onChange={(e) => set('right', e.target.value)}
                    />
                </TextField>
            )}

            {/* Branch step pickers */}
            <BranchStepPicker
                label="Steps to run when true"
                configKey="trueBranchSteps"
                config={config}
                onChange={onChange}
                allSteps={allSteps}
                selfId={stepId}
                disabled={disabled}
            />
            <BranchStepPicker
                label="Steps to skip when true (false branch)"
                configKey="falseBranchSteps"
                config={config}
                onChange={onChange}
                allSteps={allSteps}
                selfId={stepId}
                disabled={disabled}
            />
            <p className="text-xs text-muted">
                Steps in the false branch are skipped when the condition passes. Leave empty to
                continue all downstream steps.
            </p>
        </div>
    );
}
