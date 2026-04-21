import { useState } from 'react';
import { Input, Label, TextField } from '@heroui/react';
import type { TenantSecret } from '#/lib/api/types/contracts';

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface Header {
    key: string;
    value: string;
}

interface StepFormApiCallProps {
    config: Record<string, unknown>;
    onChange: (config: Record<string, unknown>) => void;
    secrets?: TenantSecret[];
    issues?: Map<string, string>;
    disabled?: boolean;
}

function str(v: unknown, fallback = ''): string {
    return typeof v === 'string' ? v : fallback;
}
function num(v: unknown, fallback: number): number {
    return typeof v === 'number' ? v : fallback;
}
function bool(v: unknown, fallback: boolean): boolean {
    return typeof v === 'boolean' ? v : fallback;
}

function headersToArray(headers: unknown): Header[] {
    if (!headers || typeof headers !== 'object') return [];
    return Object.entries(headers as Record<string, string>).map(([key, value]) => ({
        key,
        value,
    }));
}

function headersFromArray(arr: Header[]): Record<string, string> | undefined {
    const valid = arr.filter((h) => h.key.trim());
    if (valid.length === 0) return undefined;
    return Object.fromEntries(valid.map((h) => [h.key.trim(), h.value]));
}

export function StepFormApiCall({
    config,
    onChange,
    secrets = [],
    issues,
    disabled,
}: StepFormApiCallProps) {
    const [headers, setHeaders] = useState<Header[]>(() => headersToArray(config.headers));

    const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });

    const updateHeaders = (next: Header[]) => {
        setHeaders(next);
        onChange({ ...config, headers: headersFromArray(next) });
    };

    const addHeader = () => updateHeaders([...headers, { key: '', value: '' }]);
    const removeHeader = (i: number) => updateHeaders(headers.filter((_, idx) => idx !== i));
    const updateHeader = (i: number, patch: Partial<Header>) =>
        updateHeaders(headers.map((h, idx) => (idx === i ? { ...h, ...patch } : h)));

    const domainsText = Array.isArray(config.allowedDomains)
        ? (config.allowedDomains as string[]).join('\n')
        : '';

    const err = (f: string) => issues?.get(`config.${f}`);

    return (
        <div className="flex flex-col gap-4">
            {/* URL + method */}
            <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                    URL <span className="text-danger">*</span>
                </label>
                <div className="flex gap-2">
                    <select
                        disabled={disabled}
                        className="h-10 w-28 shrink-0 rounded-lg border border-border/90 bg-surface px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                        value={str(config.method, 'GET')}
                        onChange={(e) => set('method', e.target.value)}
                    >
                        {(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as HttpMethod[]).map(
                            (m) => (
                                <option key={m} value={m}>
                                    {m}
                                </option>
                            ),
                        )}
                    </select>
                    <input
                        disabled={disabled}
                        className={`h-10 flex-1 rounded-lg border bg-surface px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60 ${err('url') ? 'border-danger' : 'border-border/90'
                            }`}
                        placeholder="https://api.example.com/endpoint"
                        value={str(config.url)}
                        onChange={(e) => set('url', e.target.value)}
                    />
                </div>
                {err('url') && <p className="text-xs text-danger">{err('url')}</p>}
            </div>

            {/* Request headers */}
            <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Headers
                </span>
                {headers.map((h, i) => (
                    <div key={i} className="flex items-center gap-2">
                        <input
                            disabled={disabled}
                            className="h-9 flex-1 rounded-lg border border-border/90 bg-surface px-2 font-mono text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60"
                            placeholder="X-Header-Name"
                            value={h.key}
                            onChange={(e) => updateHeader(i, { key: e.target.value })}
                        />
                        <input
                            disabled={disabled}
                            className="h-9 flex-1 rounded-lg border border-border/90 bg-surface px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60"
                            placeholder="value"
                            value={h.value}
                            onChange={(e) => updateHeader(i, { value: e.target.value })}
                        />
                        <button
                            type="button"
                            disabled={disabled}
                            onClick={() => removeHeader(i)}
                            className="text-muted hover:text-danger disabled:opacity-40"
                        >
                            ×
                        </button>
                    </div>
                ))}
                <button
                    type="button"
                    disabled={disabled}
                    onClick={addHeader}
                    className="self-start rounded-lg border border-dashed border-border/80 px-3 py-1 text-xs text-muted hover:border-primary/50 hover:text-foreground disabled:opacity-40"
                >
                    + Add header
                </button>
            </div>

            {/* Request body (POST/PUT/PATCH) */}
            {['POST', 'PUT', 'PATCH'].includes(str(config.method, 'GET')) && (
                <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Body (JSON or string)
                    </label>
                    <textarea
                        disabled={disabled}
                        className="min-h-[100px] w-full rounded-lg border border-border/90 bg-surface px-3 py-2 font-mono text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60"
                        placeholder='{"key": "{{trigger.value}}"}'
                        value={
                            typeof config.body === 'string'
                                ? config.body
                                : config.body
                                    ? JSON.stringify(config.body, null, 2)
                                    : ''
                        }
                        onChange={(e) => {
                            const text = e.target.value;
                            try {
                                set('body', JSON.parse(text));
                            } catch {
                                set('body', text || undefined);
                            }
                        }}
                    />
                </div>
            )}

            {/* Secret injection */}
            <details>
                <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-muted hover:text-foreground">
                    Secret header injection
                </summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <TextField isDisabled={disabled} isInvalid={Boolean(err('secretHeaderName'))}>
                        <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                            Header name
                        </Label>
                        <Input
                            className="border-border/90 bg-surface"
                            placeholder="Authorization"
                            value={str(config.secretHeaderName)}
                            onChange={(e) =>
                                set('secretHeaderName', e.target.value || undefined)
                            }
                        />
                        {err('secretHeaderName') && (
                            <p className="mt-0.5 text-xs text-danger">
                                {err('secretHeaderName')}
                            </p>
                        )}
                    </TextField>

                    <div className="flex flex-col gap-1.5">
                        <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                            Secret key ref
                        </label>
                        {secrets.length > 0 ? (
                            <select
                                disabled={disabled}
                                className={`h-10 rounded-lg border bg-surface px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 ${err('secretKeyRef') ? 'border-danger' : 'border-border/90'
                                    }`}
                                value={str(config.secretKeyRef)}
                                onChange={(e) =>
                                    set('secretKeyRef', e.target.value || undefined)
                                }
                            >
                                <option value="">None</option>
                                {secrets.map((s) => (
                                    <option key={s.id} value={s.key}>
                                        {s.key}
                                    </option>
                                ))}
                            </select>
                        ) : (
                            <TextField
                                isDisabled={disabled}
                                isInvalid={Boolean(err('secretKeyRef'))}
                            >
                                <Input
                                    className="border-border/90 bg-surface"
                                    placeholder="MY_API_KEY"
                                    value={str(config.secretKeyRef)}
                                    onChange={(e) =>
                                        set('secretKeyRef', e.target.value || undefined)
                                    }
                                />
                            </TextField>
                        )}
                        {err('secretKeyRef') && (
                            <p className="text-xs text-danger">{err('secretKeyRef')}</p>
                        )}
                    </div>

                    <TextField isDisabled={disabled}>
                        <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                            Header value prefix
                        </Label>
                        <Input
                            className="border-border/90 bg-surface"
                            placeholder="Bearer "
                            value={str(config.secretHeaderPrefix)}
                            onChange={(e) =>
                                set('secretHeaderPrefix', e.target.value || undefined)
                            }
                        />
                    </TextField>
                </div>
            </details>

            {/* Advanced */}
            <details>
                <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-muted hover:text-foreground">
                    Advanced settings
                </summary>
                <div className="mt-3 flex flex-col gap-4">
                    <div className="grid gap-3 sm:grid-cols-3">
                        <TextField isDisabled={disabled}>
                            <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                Timeout (ms)
                            </Label>
                            <Input
                                type="number"
                                className="border-border/90 bg-surface"
                                value={num(config.timeoutMs, 30_000)}
                                onChange={(e) => set('timeoutMs', Number(e.target.value))}
                            />
                        </TextField>
                        <TextField isDisabled={disabled}>
                            <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                Max retries
                            </Label>
                            <Input
                                type="number"
                                min={0}
                                max={5}
                                className="border-border/90 bg-surface"
                                value={num(config.maxRetries, 2)}
                                onChange={(e) => set('maxRetries', Number(e.target.value))}
                            />
                        </TextField>
                        <div className="flex items-end gap-2 pb-1">
                            <label className="flex items-center gap-2 text-sm text-foreground">
                                <input
                                    type="checkbox"
                                    disabled={disabled}
                                    className="accent-primary"
                                    checked={bool(config.expectJson, true)}
                                    onChange={(e) => set('expectJson', e.target.checked)}
                                />
                                Expect JSON response
                            </label>
                        </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                            Allowed domains{' '}
                            <span className="font-normal text-muted/70">(one per line)</span>
                        </label>
                        <textarea
                            disabled={disabled}
                            className="min-h-[80px] w-full rounded-lg border border-border/90 bg-surface px-3 py-2 font-mono text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60"
                            placeholder="api.example.com"
                            value={domainsText}
                            onChange={(e) =>
                                set(
                                    'allowedDomains',
                                    e.target.value
                                        .split('\n')
                                        .map((d) => d.trim())
                                        .filter(Boolean),
                                )
                            }
                        />
                        {err('allowedDomains') && (
                            <p className="text-xs text-danger">{err('allowedDomains')}</p>
                        )}
                    </div>
                </div>
            </details>
        </div>
    );
}
