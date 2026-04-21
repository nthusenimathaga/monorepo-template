import { Button, Input, Label, TextField } from '@heroui/react';
import type { Field, TriggerFilterOperator } from '#/lib/api/types/contracts';
import {
    FILTER_OPERATORS,
    newFilterRule,
    type FilterRuleDraft,
} from '../lib/trigger-form';

interface RuleBuilderProps {
    match: 'all' | 'any';
    rules: FilterRuleDraft[];
    /** Optional list of known fields (for the current collection) used to
     * populate the field-name dropdown. When empty, a free-text input is
     * rendered so operators can reference ad-hoc payload keys. */
    availableFields?: Field[];
    onChange: (next: { match: 'all' | 'any'; rules: FilterRuleDraft[] }) => void;
    isDisabled?: boolean;
}

export function RuleBuilder({
    match,
    rules,
    availableFields,
    onChange,
    isDisabled,
}: RuleBuilderProps) {
    const setMatch = (value: 'all' | 'any') => onChange({ match: value, rules });
    const setRules = (next: FilterRuleDraft[]) => onChange({ match, rules: next });

    const updateRule = (index: number, patch: Partial<FilterRuleDraft>) => {
        setRules(rules.map((r, i) => (i === index ? { ...r, ...patch } : r)));
    };
    const removeRule = (index: number) => setRules(rules.filter((_, i) => i !== index));
    const addRule = () => setRules([...rules, newFilterRule()]);

    const fieldOptions = availableFields ?? [];

    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
                <span className="text-sm font-semibold text-foreground">Match</span>
                <div className="inline-flex rounded-lg border border-border/90 bg-background p-0.5">
                    {(['all', 'any'] as const).map((option) => (
                        <button
                            key={option}
                            type="button"
                            disabled={isDisabled}
                            onClick={() => setMatch(option)}
                            className={`rounded-md px-3 py-1 text-xs font-semibold uppercase tracking-wide transition ${match === option
                                    ? 'bg-primary text-primary-foreground shadow-sm'
                                    : 'text-muted hover:text-foreground'
                                }`}
                        >
                            {option === 'all' ? 'All (AND)' : 'Any (OR)'}
                        </button>
                    ))}
                </div>
                <span className="text-xs text-muted">
                    {match === 'all'
                        ? 'All rules must match.'
                        : 'Any single rule matching is enough.'}
                </span>
            </div>

            {rules.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border/80 bg-background/40 p-3 text-sm text-muted">
                    No rules — this trigger will fire on every matching record event.
                </p>
            ) : (
                <ul className="flex flex-col gap-3">
                    {rules.map((rule, index) => {
                        const operatorMeta = FILTER_OPERATORS.find((o) => o.value === rule.op);
                        const showValue = operatorMeta?.takesValue ?? true;
                        return (
                            <li
                                key={index}
                                className="grid gap-2 rounded-xl border border-border/80 bg-background p-3 sm:grid-cols-[1.2fr_1fr_1.4fr_auto]"
                            >
                                {fieldOptions.length > 0 ? (
                                    <div className="flex flex-col gap-1.5">
                                        <label
                                            htmlFor={`rule-${index}-field`}
                                            className="text-xs font-semibold uppercase tracking-wide text-muted"
                                        >
                                            Field
                                        </label>
                                        <select
                                            id={`rule-${index}-field`}
                                            className="h-10 rounded-lg border border-border/90 bg-surface px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                                            value={rule.field}
                                            disabled={isDisabled}
                                            onChange={(e) =>
                                                updateRule(index, { field: e.target.value })
                                            }
                                        >
                                            <option value="">Select a field…</option>
                                            {fieldOptions.map((field) => (
                                                <option key={field.id} value={field.name}>
                                                    {field.name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                ) : (
                                    <TextField variant="secondary">
                                        <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                            Field
                                        </Label>
                                        <Input
                                            className="h-10 border-border/90 bg-surface"
                                            placeholder="status"
                                            value={rule.field}
                                            onChange={(e) =>
                                                updateRule(index, { field: e.target.value })
                                            }
                                            disabled={isDisabled}
                                        />
                                    </TextField>
                                )}

                                <div className="flex flex-col gap-1.5">
                                    <label
                                        htmlFor={`rule-${index}-op`}
                                        className="text-xs font-semibold uppercase tracking-wide text-muted"
                                    >
                                        Operator
                                    </label>
                                    <select
                                        id={`rule-${index}-op`}
                                        className="h-10 rounded-lg border border-border/90 bg-surface px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                                        value={rule.op}
                                        disabled={isDisabled}
                                        onChange={(e) =>
                                            updateRule(index, {
                                                op: e.target.value as TriggerFilterOperator,
                                            })
                                        }
                                    >
                                        {FILTER_OPERATORS.map((operator) => (
                                            <option key={operator.value} value={operator.value}>
                                                {operator.label}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                {showValue ? (
                                    <TextField variant="secondary">
                                        <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                            {rule.op === 'in' ? 'Values (comma separated)' : 'Value'}
                                        </Label>
                                        <Input
                                            className="h-10 border-border/90 bg-surface"
                                            placeholder={
                                                rule.op === 'in'
                                                    ? 'active, pending'
                                                    : rule.op === 'contains'
                                                        ? 'substring'
                                                        : 'value'
                                            }
                                            value={rule.valueText}
                                            onChange={(e) =>
                                                updateRule(index, { valueText: e.target.value })
                                            }
                                            disabled={isDisabled}
                                        />
                                    </TextField>
                                ) : (
                                    <div className="hidden sm:block" aria-hidden />
                                )}

                                <div className="flex items-end justify-end">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onPress={() => removeRule(index)}
                                        isDisabled={isDisabled}
                                    >
                                        Remove
                                    </Button>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}

            <div className="flex flex-wrap items-center gap-3">
                <Button
                    type="button"
                    variant="outline"
                    onPress={addRule}
                    isDisabled={isDisabled || rules.length >= 20}
                >
                    Add rule
                </Button>
                {rules.length >= 20 ? (
                    <span className="text-xs text-warning">
                        Maximum of 20 rules reached.
                    </span>
                ) : null}
            </div>
        </div>
    );
}
