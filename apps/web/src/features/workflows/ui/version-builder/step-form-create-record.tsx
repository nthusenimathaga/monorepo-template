import { Input, TextField } from '@heroui/react';
import type { Collection } from '#/lib/api/types/contracts';

interface KVEntry {
    key: string;
    value: string;
}

interface RecordValuesEditorProps {
    values: Record<string, unknown>;
    onChange: (values: Record<string, unknown>) => void;
    disabled?: boolean;
    issues?: Map<string, string>;
    fieldPrefix?: string;
}

function entriesToKV(values: Record<string, unknown>): KVEntry[] {
    return Object.entries(values).map(([key, value]) => ({
        key,
        value: value !== null && value !== undefined ? String(value) : '',
    }));
}

/**
 * Coerces a string-form value to a primitive. Numbers and booleans are
 * preserved; everything else stays a string. Allows `{{template}}` tokens
 * to pass through as strings.
 */
function coerceValue(v: string): unknown {
    if (v === 'true') return true;
    if (v === 'false') return false;
    const n = Number(v);
    if (!isNaN(n) && v.trim() !== '') return n;
    return v;
}

function kvToRecord(entries: KVEntry[]): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    for (const { key, value } of entries) {
        if (key.trim()) {
            result[key.trim()] = coerceValue(value);
        }
    }
    return result;
}

export function RecordValuesEditor({
    values,
    onChange,
    disabled,
    issues,
    fieldPrefix = 'config.values',
}: RecordValuesEditorProps) {
    const entries = entriesToKV(values);

    const update = (i: number, patch: Partial<KVEntry>) => {
        const next = entries.map((e, idx) => (idx === i ? { ...e, ...patch } : e));
        onChange(kvToRecord(next));
    };
    const remove = (i: number) => {
        const next = entries.filter((_, idx) => idx !== i);
        onChange(kvToRecord(next));
    };
    const add = () => {
        onChange(kvToRecord([...entries, { key: '', value: '' }]));
    };

    const err = (f: string) => issues?.get(`${fieldPrefix}.${f}`);

    return (
        <div className="flex flex-col gap-2">
            {entries.map((e, i) => {
                const fieldErr = err(e.key);
                return (
                    <div key={i} className="flex items-center gap-2">
                        <input
                            disabled={disabled}
                            className="h-9 flex-1 rounded-lg border border-border/90 bg-surface px-2 font-mono text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60"
                            placeholder="fieldName"
                            value={e.key}
                            onChange={(ev) => update(i, { key: ev.target.value })}
                        />
                        <input
                            disabled={disabled}
                            className={`h-9 flex-1 rounded-lg border bg-surface px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60 ${fieldErr ? 'border-danger' : 'border-border/90'
                                }`}
                            placeholder="value or {{ctx.path}}"
                            value={e.value}
                            onChange={(ev) => update(i, { value: ev.target.value })}
                        />
                        <button
                            type="button"
                            disabled={disabled}
                            onClick={() => remove(i)}
                            className="text-muted hover:text-danger disabled:opacity-40"
                        >
                            ×
                        </button>
                    </div>
                );
            })}
            <button
                type="button"
                disabled={disabled}
                onClick={add}
                className="self-start rounded-lg border border-dashed border-border/80 px-3 py-1 text-xs text-muted hover:border-primary/50 hover:text-foreground disabled:opacity-40"
            >
                + Add field
            </button>
        </div>
    );
}

interface StepFormCreateRecordProps {
    config: Record<string, unknown>;
    onChange: (config: Record<string, unknown>) => void;
    collections?: Collection[];
    issues?: Map<string, string>;
    disabled?: boolean;
}

function str(v: unknown, fallback = ''): string {
    return typeof v === 'string' ? v : fallback;
}

export function StepFormCreateRecord({
    config,
    onChange,
    collections = [],
    issues,
    disabled,
}: StepFormCreateRecordProps) {
    const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
    const values = (config.values as Record<string, unknown>) ?? {};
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

            {/* Values */}
            <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Field values
                </span>
                <p className="text-xs text-muted">
                    Values may use <code className="text-foreground">{'{{ctx.path}}'}</code>{' '}
                    templates resolved at execution time.
                </p>
                <RecordValuesEditor
                    values={values}
                    onChange={(next) => set('values', next)}
                    disabled={disabled}
                    issues={issues}
                    fieldPrefix="config.values"
                />
            </div>
        </div>
    );
}
