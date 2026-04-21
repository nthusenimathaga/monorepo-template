import { Input, Label, TextField } from '@heroui/react';

interface StepFormLogEventProps {
    config: Record<string, unknown>;
    onChange: (config: Record<string, unknown>) => void;
    issues?: Map<string, string>;
    disabled?: boolean;
}

const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;

function str(v: unknown, fallback = ''): string {
    return typeof v === 'string' ? v : fallback;
}

export function StepFormLogEvent({ config, onChange, issues, disabled }: StepFormLogEventProps) {
    const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
    const err = (f: string) => issues?.get(`config.${f}`);

    const dataText =
        config.data !== undefined
            ? typeof config.data === 'string'
                ? config.data
                : JSON.stringify(config.data, null, 2)
            : '';

    return (
        <div className="flex flex-col gap-4">
            {/* Level */}
            <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Level
                </label>
                <div className="inline-flex rounded-lg border border-border/90 bg-background p-0.5">
                    {LOG_LEVELS.map((level) => {
                        const current = str(config.level, 'info');
                        return (
                            <button
                                key={level}
                                type="button"
                                disabled={disabled}
                                onClick={() => set('level', level)}
                                className={`rounded-md px-3 py-1 text-xs font-semibold transition ${current === level
                                        ? 'bg-primary text-primary-foreground shadow-sm'
                                        : 'text-muted hover:text-foreground'
                                    } disabled:cursor-not-allowed disabled:opacity-50`}
                            >
                                {level}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Message */}
            <TextField isDisabled={disabled} isInvalid={Boolean(err('message'))}>
                <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Message <span className="text-danger">*</span>
                </Label>
                <Input
                    className="border-border/90 bg-surface"
                    placeholder="Processing record {{record.id}}"
                    value={str(config.message)}
                    onChange={(e) => set('message', e.target.value)}
                />
                {err('message') && (
                    <p className="mt-0.5 text-xs text-danger">{err('message')}</p>
                )}
            </TextField>

            {/* Optional data */}
            <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Data{' '}
                    <span className="font-normal text-muted/70">(optional JSON object)</span>
                </label>
                <textarea
                    disabled={disabled}
                    className="min-h-[80px] w-full rounded-lg border border-border/90 bg-surface px-3 py-2 font-mono text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60"
                    placeholder='{"recordId": "{{record.id}}"}'
                    value={dataText}
                    onChange={(e) => {
                        const text = e.target.value;
                        if (!text.trim()) {
                            set('data', undefined);
                            return;
                        }
                        try {
                            set('data', JSON.parse(text) as Record<string, unknown>);
                        } catch {
                            // Keep raw text until valid JSON is entered
                            set('data', text);
                        }
                    }}
                />
            </div>
        </div>
    );
}
