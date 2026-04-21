import { Input, Label, TextField } from '@heroui/react';
import type { Collection } from '#/lib/api/types/contracts';

/** Shared filter rule draft used by fetch_data and loop_records forms. */
export interface FilterRuleDraft {
    field: string;
    op: string;
    valueText: string;
}

export function newFilterRuleDraft(): FilterRuleDraft {
    return { field: '', op: 'eq', valueText: '' };
}

const OPERATORS = [
    { value: 'eq', label: '= equals' },
    { value: 'neq', label: '≠ not equals' },
    { value: 'gt', label: '> greater than' },
    { value: 'gte', label: '≥ greater or equal' },
    { value: 'lt', label: '< less than' },
    { value: 'lte', label: '≤ less or equal' },
    { value: 'in', label: 'in list (comma-sep)' },
    { value: 'contains', label: 'contains' },
    { value: 'notContains', label: 'does not contain' },
    { value: 'startsWith', label: 'starts with' },
    { value: 'endsWith', label: 'ends with' },
    { value: 'exists', label: 'has a value' },
];

const NO_VALUE_OPS = new Set(['exists']);

function coerceValue(text: string, op: string): unknown {
    if (op === 'exists') return undefined;
    if (op === 'in') {
        return text
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
    }
    const n = Number(text);
    if (!isNaN(n) && text.trim() !== '') return n;
    if (text === 'true') return true;
    if (text === 'false') return false;
    return text;
}

export function serializeFilterRules(
    match: 'all' | 'any',
    rules: FilterRuleDraft[],
): { match: 'all' | 'any'; rules: { field: string; op: string; value?: unknown }[] } | undefined {
    const validRules = rules.filter((r) => r.field.trim());
    if (validRules.length === 0) return undefined;
    return {
        match,
        rules: validRules.map((r) => ({
            field: r.field.trim(),
            op: r.op,
            value: coerceValue(r.valueText, r.op),
        })),
    };
}

export function deserializeFilterRules(
    filter: unknown,
): { match: 'all' | 'any'; rules: FilterRuleDraft[] } {
    if (!filter || typeof filter !== 'object') return { match: 'all', rules: [] };
    const f = filter as Record<string, unknown>;
    const rules: FilterRuleDraft[] = Array.isArray(f.rules)
        ? f.rules.map((r: unknown) => {
            const rule = r as Record<string, unknown>;
            return {
                field: String(rule.field ?? ''),
                op: String(rule.op ?? 'eq'),
                valueText:
                    Array.isArray(rule.value)
                        ? (rule.value as unknown[]).join(', ')
                        : rule.value !== undefined && rule.value !== null
                            ? String(rule.value)
                            : '',
            };
        })
        : [];
    return { match: (f.match as 'all' | 'any') ?? 'all', rules };
}

interface FilterEditorProps {
    match: 'all' | 'any';
    rules: FilterRuleDraft[];
    onChange: (match: 'all' | 'any', rules: FilterRuleDraft[]) => void;
    disabled?: boolean;
    issues?: Map<string, string>;
    fieldPrefix?: string;
}

export function FilterEditor({
    match,
    rules,
    onChange,
    disabled,
    issues,
    fieldPrefix = 'config.filter',
}: FilterEditorProps) {
    const updateRule = (i: number, patch: Partial<FilterRuleDraft>) => {
        onChange(
            match,
            rules.map((r, idx) => (idx === i ? { ...r, ...patch } : r)),
        );
    };
    const removeRule = (i: number) => onChange(match, rules.filter((_, idx) => idx !== i));

    const err = (f: string) => issues?.get(`${fieldPrefix}.${f}`);

    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center gap-3">
                <span className="text-xs font-semibold text-muted">Match</span>
                <div className="inline-flex rounded-lg border border-border/90 bg-background p-0.5">
                    {(['all', 'any'] as const).map((opt) => (
                        <button
                            key={opt}
                            type="button"
                            disabled={disabled}
                            onClick={() => onChange(opt, rules)}
                            className={`rounded-md px-3 py-1 text-xs font-semibold transition ${match === opt
                                    ? 'bg-primary text-primary-foreground shadow-sm'
                                    : 'text-muted hover:text-foreground'
                                } disabled:cursor-not-allowed disabled:opacity-50`}
                        >
                            {opt === 'all' ? 'All (AND)' : 'Any (OR)'}
                        </button>
                    ))}
                </div>
            </div>

            {rules.map((rule, i) => {
                const noValue = NO_VALUE_OPS.has(rule.op);
                return (
                    <div
                        key={i}
                        className="grid items-start gap-2 rounded-xl border border-border/80 bg-background p-2 sm:grid-cols-[1.2fr_1fr_1.4fr_auto]"
                    >
                        <TextField isDisabled={disabled}>
                            <Label className="text-xs text-muted">Field</Label>
                            <Input
                                className="h-9 border-border/90 bg-surface text-xs"
                                placeholder="fieldName"
                                value={rule.field}
                                onChange={(e) => updateRule(i, { field: e.target.value })}
                            />
                        </TextField>
                        <div className="flex flex-col gap-1">
                            <label className="text-xs text-muted">Operator</label>
                            <select
                                disabled={disabled}
                                className="h-9 rounded-lg border border-border/90 bg-surface px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                                value={rule.op}
                                onChange={(e) => updateRule(i, { op: e.target.value })}
                            >
                                {OPERATORS.map(({ value, label }) => (
                                    <option key={value} value={value}>
                                        {label}
                                    </option>
                                ))}
                            </select>
                        </div>
                        {!noValue ? (
                            <TextField isDisabled={disabled}>
                                <Label className="text-xs text-muted">Value</Label>
                                <Input
                                    className="h-9 border-border/90 bg-surface text-xs"
                                    placeholder={rule.op === 'in' ? 'a, b, c' : 'value'}
                                    value={rule.valueText}
                                    onChange={(e) =>
                                        updateRule(i, { valueText: e.target.value })
                                    }
                                />
                            </TextField>
                        ) : (
                            <div />
                        )}
                        <button
                            type="button"
                            disabled={disabled}
                            onClick={() => removeRule(i)}
                            className="mt-5 text-muted hover:text-danger disabled:opacity-40"
                        >
                            ×
                        </button>
                    </div>
                );
            })}
            {err('rules') && <p className="text-xs text-danger">{err('rules')}</p>}

            <button
                type="button"
                disabled={disabled}
                onClick={() => onChange(match, [...rules, newFilterRuleDraft()])}
                className="self-start rounded-lg border border-dashed border-border/80 px-3 py-1 text-xs text-muted hover:border-primary/50 hover:text-foreground disabled:opacity-40"
            >
                + Add filter rule
            </button>
        </div>
    );
}

interface StepFormFetchDataProps {
    config: Record<string, unknown>;
    onChange: (config: Record<string, unknown>) => void;
    collections?: Collection[];
    issues?: Map<string, string>;
    disabled?: boolean;
}

function str(v: unknown, fallback = ''): string {
    return typeof v === 'string' ? v : fallback;
}
function num(v: unknown, fallback: number): number {
    return typeof v === 'number' ? v : fallback;
}

export function StepFormFetchData({
    config,
    onChange,
    collections = [],
    issues,
    disabled,
}: StepFormFetchDataProps) {
    const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
    const filterData = deserializeFilterRules(config.filter);
    const orderBy = config.orderBy as { field?: string; direction?: string } | undefined;

    const handleFilterChange = (match: 'all' | 'any', rules: FilterRuleDraft[]) => {
        const serialized = serializeFilterRules(match, rules);
        set('filter', serialized);
    };

    const err = (f: string) => issues?.get(`config.${f}`);

    return (
        <div className="flex flex-col gap-4">
            {/* Collection */}
            <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Collection <span className="text-danger">*</span>
                </label>
                {collections.length > 0 ? (
                    <select
                        disabled={disabled}
                        className={`h-10 rounded-lg border bg-surface px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 ${err('collection') ? 'border-danger' : 'border-border/90'
                            }`}
                        value={str(config.collection)}
                        onChange={(e) => set('collection', e.target.value)}
                    >
                        <option value="">Select a collection…</option>
                        {collections.map((c) => (
                            <option key={c.id} value={c.name}>
                                {c.name}
                            </option>
                        ))}
                    </select>
                ) : (
                    <TextField isDisabled={disabled} isInvalid={Boolean(err('collection'))}>
                        <Input
                            className="border-border/90 bg-surface"
                            placeholder="customers"
                            value={str(config.collection)}
                            onChange={(e) => set('collection', e.target.value)}
                        />
                    </TextField>
                )}
                {err('collection') && (
                    <p className="text-xs text-danger">{err('collection')}</p>
                )}
            </div>

            {/* Limit / offset */}
            <div className="grid gap-3 sm:grid-cols-2">
                <TextField isDisabled={disabled}>
                    <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Limit
                    </Label>
                    <Input
                        type="number"
                        min={1}
                        max={1000}
                        className="border-border/90 bg-surface"
                        value={num(config.limit, 100)}
                        onChange={(e) => set('limit', Number(e.target.value))}
                    />
                </TextField>
                <TextField isDisabled={disabled}>
                    <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Offset
                    </Label>
                    <Input
                        type="number"
                        min={0}
                        className="border-border/90 bg-surface"
                        value={num(config.offset, 0)}
                        onChange={(e) => set('offset', Number(e.target.value))}
                    />
                </TextField>
            </div>

            {/* Order by */}
            <div className="grid gap-3 sm:grid-cols-2">
                <TextField isDisabled={disabled}>
                    <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Order by field
                    </Label>
                    <Input
                        className="border-border/90 bg-surface"
                        placeholder="createdAt"
                        value={str(orderBy?.field, 'createdAt')}
                        onChange={(e) =>
                            set('orderBy', {
                                ...(orderBy ?? {}),
                                field: e.target.value,
                                direction: orderBy?.direction ?? 'desc',
                            })
                        }
                    />
                </TextField>
                <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Direction
                    </label>
                    <select
                        disabled={disabled}
                        className="h-10 rounded-lg border border-border/90 bg-surface px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                        value={str(orderBy?.direction, 'desc')}
                        onChange={(e) =>
                            set('orderBy', {
                                ...(orderBy ?? { field: 'createdAt' }),
                                direction: e.target.value,
                            })
                        }
                    >
                        <option value="desc">Descending</option>
                        <option value="asc">Ascending</option>
                    </select>
                </div>
            </div>

            {/* Filter rules */}
            <details>
                <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-muted hover:text-foreground">
                    Filter rules
                    {filterData.rules.length > 0 && (
                        <span className="ml-1.5 rounded-full bg-primary/10 px-2 py-0.5 text-primary">
                            {filterData.rules.length}
                        </span>
                    )}
                </summary>
                <div className="mt-3">
                    <FilterEditor
                        match={filterData.match}
                        rules={filterData.rules}
                        onChange={handleFilterChange}
                        disabled={disabled}
                        issues={issues}
                        fieldPrefix="config.filter"
                    />
                </div>
            </details>
        </div>
    );
}
