import { Input, Label, TextField } from '@heroui/react';
import type { Collection } from '#/lib/api/types/contracts';
import { RecordValuesEditor } from './step-form-create-record';

interface StepFormUpdateRecordProps {
    config: Record<string, unknown>;
    onChange: (config: Record<string, unknown>) => void;
    collections?: Collection[];
    issues?: Map<string, string>;
    disabled?: boolean;
}

function str(v: unknown, fallback = ''): string {
    return typeof v === 'string' ? v : fallback;
}

export function StepFormUpdateRecord({
    config,
    onChange,
    collections = [],
    issues,
    disabled,
}: StepFormUpdateRecordProps) {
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

            {/* Record ID */}
            <TextField isDisabled={disabled} isInvalid={Boolean(err('recordId'))}>
                <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Record ID <span className="text-danger">*</span>
                </Label>
                <Input
                    className="border-border/90 bg-surface font-mono"
                    placeholder="{{fetch_customers.records.0.id}}"
                    value={str(config.recordId)}
                    onChange={(e) => set('recordId', e.target.value)}
                />
                <p className="mt-0.5 text-xs text-muted">
                    Supports <code className="text-foreground">{'{{template}}'}</code> tokens.
                </p>
                {err('recordId') && (
                    <p className="mt-0.5 text-xs text-danger">{err('recordId')}</p>
                )}
            </TextField>

            {/* Values */}
            <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Fields to update
                </span>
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
