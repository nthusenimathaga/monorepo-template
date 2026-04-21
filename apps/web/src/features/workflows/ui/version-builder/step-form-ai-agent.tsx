import { Input, Label, TextField } from '@heroui/react';

const AI_TOOLS = [
    { value: 'get_run_context', label: 'Get run context' },
    { value: 'get_workflow_context', label: 'Get workflow context' },
    { value: 'list_workflows', label: 'List workflows' },
    { value: 'trigger_workflow', label: 'Trigger workflow' },
    { value: 'schedule_followup', label: 'Schedule follow-up' },
    { value: 'fetch_url', label: 'Fetch URL (network)' },
    { value: 'call_rest_api', label: 'Call REST API (network)' },
] as const;

const NETWORK_TOOLS = new Set(['fetch_url', 'call_rest_api']);

interface StepFormAiAgentProps {
    config: Record<string, unknown>;
    onChange: (config: Record<string, unknown>) => void;
    issues?: Map<string, string>;
    disabled?: boolean;
}

function str(v: unknown, fallback = ''): string {
    return typeof v === 'string' ? v : fallback;
}
function num(v: unknown, fallback: number): number {
    return typeof v === 'number' ? v : fallback;
}
function strArr(v: unknown): string[] {
    return Array.isArray(v) ? (v as string[]) : [];
}

export function StepFormAiAgent({ config, onChange, issues, disabled }: StepFormAiAgentProps) {
    const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });

    const tools = strArr(config.tools);
    const toggleTool = (tool: string) => {
        const next = tools.includes(tool)
            ? tools.filter((t) => t !== tool)
            : [...tools, tool];
        set('tools', next);
    };

    const hasNetworkTool = tools.some((t) => NETWORK_TOOLS.has(t));
    const domains = strArr(config.allowedOutboundDomains).join('\n');

    return (
        <div className="flex flex-col gap-4">
            {/* Model */}
            <TextField isDisabled={disabled} isInvalid={issues?.has('config.model')}>
                <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Model
                </Label>
                <Input
                    className="border-border/90 bg-surface"
                    placeholder="gpt-4o-mini"
                    value={str(config.model, 'gpt-4o-mini')}
                    onChange={(e) => set('model', e.target.value)}
                />
                {issues?.has('config.model') && (
                    <p className="mt-0.5 text-xs text-danger">{issues.get('config.model')}</p>
                )}
            </TextField>

            {/* Prompt */}
            <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Prompt <span className="text-danger">*</span>
                </label>
                <textarea
                    disabled={disabled}
                    className={`min-h-[100px] w-full rounded-lg border bg-surface px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60 ${issues?.has('config.prompt')
                            ? 'border-danger'
                            : 'border-border/90'
                        }`}
                    placeholder="You are helping…"
                    value={str(config.prompt)}
                    onChange={(e) => set('prompt', e.target.value)}
                />
                {issues?.has('config.prompt') && (
                    <p className="text-xs text-danger">{issues.get('config.prompt')}</p>
                )}
            </div>

            {/* System prompt */}
            <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                    System prompt
                </label>
                <textarea
                    disabled={disabled}
                    className="min-h-[80px] w-full rounded-lg border border-border/90 bg-surface px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60"
                    placeholder="You are a workflow automation assistant."
                    value={str(config.systemPrompt, 'You are a workflow automation assistant.')}
                    onChange={(e) => set('systemPrompt', e.target.value)}
                />
            </div>

            {/* Tools */}
            <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Tools
                </span>
                <div className="flex flex-wrap gap-2">
                    {AI_TOOLS.map(({ value, label }) => {
                        const active = tools.includes(value);
                        return (
                            <button
                                key={value}
                                type="button"
                                disabled={disabled}
                                onClick={() => toggleTool(value)}
                                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${active
                                        ? 'border-primary bg-primary/10 text-primary'
                                        : 'border-border/80 bg-surface text-muted hover:border-primary/40 hover:text-foreground'
                                    } disabled:cursor-not-allowed disabled:opacity-50`}
                            >
                                {label}
                            </button>
                        );
                    })}
                </div>
                {issues?.has('config.tools') && (
                    <p className="text-xs text-danger">{issues.get('config.tools')}</p>
                )}
            </div>

            {/* Allowed outbound domains — required when any network tool is enabled */}
            {hasNetworkTool && (
                <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Allowed outbound domains{' '}
                        <span className="text-danger">*</span>
                        <span className="ml-1 font-normal text-muted/70">(one per line)</span>
                    </label>
                    <textarea
                        disabled={disabled}
                        className={`min-h-[80px] w-full rounded-lg border bg-surface px-3 py-2 font-mono text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60 ${issues?.has('config.allowedOutboundDomains')
                                ? 'border-danger'
                                : 'border-border/90'
                            }`}
                        placeholder="api.example.com"
                        value={domains}
                        onChange={(e) =>
                            set(
                                'allowedOutboundDomains',
                                e.target.value
                                    .split('\n')
                                    .map((d) => d.trim())
                                    .filter(Boolean),
                            )
                        }
                    />
                    {issues?.has('config.allowedOutboundDomains') && (
                        <p className="text-xs text-danger">
                            {issues.get('config.allowedOutboundDomains')}
                        </p>
                    )}
                </div>
            )}

            {/* Advanced numeric settings */}
            <details className="group">
                <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-muted hover:text-foreground">
                    Advanced settings
                </summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <TextField isDisabled={disabled}>
                        <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                            Max iterations
                        </Label>
                        <Input
                            type="number"
                            className="border-border/90 bg-surface"
                            value={num(config.maxIterations, 6)}
                            onChange={(e) => set('maxIterations', Number(e.target.value))}
                        />
                    </TextField>
                    <TextField isDisabled={disabled}>
                        <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                            Temperature (0–1)
                        </Label>
                        <Input
                            type="number"
                            step="0.05"
                            min={0}
                            max={1}
                            className="border-border/90 bg-surface"
                            value={num(config.temperature, 0.2)}
                            onChange={(e) => set('temperature', Number(e.target.value))}
                        />
                    </TextField>
                    <div className="flex flex-col gap-1.5">
                        <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                            Output mode
                        </label>
                        <select
                            disabled={disabled}
                            className="h-10 rounded-lg border border-border/90 bg-surface px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                            value={str(config.outputMode, 'text')}
                            onChange={(e) => set('outputMode', e.target.value)}
                        >
                            <option value="text">text</option>
                            <option value="json">json</option>
                        </select>
                    </div>
                </div>
            </details>
        </div>
    );
}
