import { Input, Label, TextField } from '@heroui/react';
import type { Collection } from '#/lib/api/types/contracts';
import {
    FilterEditor,
    deserializeFilterRules,
    serializeFilterRules,
} from './step-form-fetch-data';

interface StepFormLoopRecordsProps {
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

export function StepFormLoopRecords({
    config,
    onChange,
    collections = [],
    issues,
    disabled,
}: StepFormLoopRecordsProps) {
    const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });

    const filterData = deserializeFilterRules(config.filter);
    const orderBy = config.orderBy as { field?: string; direction?: string } | undefined;

    const handleFilterChange = (match: 'all' | 'any', rules: typeof filterData.rules) => {
        set('filter', serializeFilterRules(match, rules));
    };

    const switchSource = (source: 'collection' | 'itemsPath') => {
        if (source === 'collection') {
            onChange({ ...config, itemsPath: undefined });
        } else {
            onChange({ ...config, collection: undefined, filter: undefined, orderBy: undefined });
        }
    };

    const err = (f: string) => issues?.get(`config.${f}`);
    const source: 'collection' | 'itemsPath' = config.itemsPath ? 'itemsPath' : 'collection';

    return (
        <div className="flex flex-col gap-4">
            {/* Source type */}
            <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Items source <span className="text-danger">*</span>
                </span>
                <div className="inline-flex rounded-lg border border-border/90 bg-background p-0.5">
                    {(['collection', 'itemsPath'] as const).map((opt) => (
                        <button
                            key={opt}
                            type="button"
                            disabled={disabled}
                            onClick={() => switchSource(opt)}
                            className={`rounded-md px-4 py-1.5 text-xs font-semibold transition ${source === opt
                                ? 'bg-primary text-primary-foreground shadow-sm'
                                : 'text-muted hover:text-foreground'
                                } disabled:cursor-not-allowed disabled:opacity-50`}
                        >
                            {opt === 'collection' ? 'Collection' : 'Context path'}
                        </button>
                    ))}
                </div>
                {(err('collection') ?? err('itemsPath')) && (
                    <p className="text-xs text-danger">
                        {err('collection') ?? err('itemsPath')}
                    </p>
                )}
            </div>

            {source === 'collection' ? (
                <>
                    {/* Collection picker */}
                    <div className="flex flex-col gap-1.5">
                        <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                            Collection
                        </label>
                        {collections.length > 0 ? (
                            <select
                                disabled={disabled}
                                className="h-10 rounded-lg border border-border/90 bg-surface px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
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
                            <TextField isDisabled={disabled}>
                                <Input
                                    className="border-border/90 bg-surface"
                                    placeholder="customers"
                                    value={str(config.collection)}
                                    onChange={(e) => set('collection', e.target.value)}
                                />
                            </TextField>
                        )}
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
                </>
            ) : (
                /* itemsPath */
                <TextField
                    isDisabled={disabled}
                    isInvalid={Boolean(err('itemsPath'))}
                >
                    <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Items path <span className="text-danger">*</span>
                    </Label>
                    <Input
                        className="border-border/90 bg-surface font-mono"
                        placeholder="fetch_customers.records"
                        value={str(config.itemsPath)}
                        onChange={(e) => set('itemsPath', e.target.value)}
                    />
                    <p className="mt-0.5 text-xs text-muted">
                        JSON path into the workflow context (e.g. stepId.records)
                    </p>
                    {err('itemsPath') && (
                        <p className="mt-0.5 text-xs text-danger">{err('itemsPath')}</p>
                    )}
                </TextField>
            )}

            {/* Max iterations */}
            <TextField isDisabled={disabled}>
                <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Max iterations
                </Label>
                <Input
                    type="number"
                    min={1}
                    max={1000}
                    className="border-border/90 bg-surface"
                    value={num(config.maxIterations, 100)}
                    onChange={(e) => set('maxIterations', Number(e.target.value))}
                />
            </TextField>
        </div>
    );
}
