import { Input, Label, TextField } from '@heroui/react';

interface StepFormDelayProps {
    config: Record<string, unknown>;
    onChange: (config: Record<string, unknown>) => void;
    issues?: Map<string, string>;
    disabled?: boolean;
}

function num(v: unknown, fallback: number): number {
    return typeof v === 'number' ? v : fallback;
}

/** Common delay presets in milliseconds. */
const PRESETS: { label: string; ms: number }[] = [
    { label: '1 s', ms: 1_000 },
    { label: '5 s', ms: 5_000 },
    { label: '30 s', ms: 30_000 },
    { label: '1 min', ms: 60_000 },
    { label: '5 min', ms: 300_000 },
];

export function StepFormDelay({ config, onChange, issues, disabled }: StepFormDelayProps) {
    const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
    const delayMs = num(config.delayMs, 1_000);
    const err = issues?.get('config.delayMs');

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
                {PRESETS.map(({ label, ms }) => (
                    <button
                        key={ms}
                        type="button"
                        disabled={disabled}
                        onClick={() => set('delayMs', ms)}
                        className={`rounded-full border px-3 py-1 text-xs font-medium transition ${delayMs === ms
                                ? 'border-primary bg-primary/10 text-primary'
                                : 'border-border/80 bg-surface text-muted hover:border-primary/40 hover:text-foreground'
                            } disabled:cursor-not-allowed disabled:opacity-50`}
                    >
                        {label}
                    </button>
                ))}
            </div>

            <TextField isDisabled={disabled} isInvalid={Boolean(err)}>
                <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Delay (milliseconds)
                </Label>
                <Input
                    type="number"
                    min={1}
                    className="border-border/90 bg-surface"
                    value={delayMs}
                    onChange={(e) => set('delayMs', Number(e.target.value))}
                />
                {err && <p className="mt-0.5 text-xs text-danger">{err}</p>}
            </TextField>

            <p className="text-xs text-muted">
                Maximum delay is capped by the worker's step timeout
                (<code className="text-foreground">WORKER_STEP_TIMEOUT_MS</code>). Use a{' '}
                <em>scheduled</em> trigger for delays beyond a few minutes.
            </p>
        </div>
    );
}
