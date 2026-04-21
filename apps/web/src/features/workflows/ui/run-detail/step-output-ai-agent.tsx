import { formatJsonForDisplay } from '../../lib/redact';

interface ToolCall {
    tool: string;
    args?: unknown;
    result?: unknown;
}

function isToolCall(v: unknown): v is ToolCall {
    return typeof v === 'object' && v !== null && typeof (v as Record<string, unknown>).tool === 'string';
}

function isAiAgentOutput(v: unknown): v is Record<string, unknown> {
    if (typeof v !== 'object' || v === null) return false;
    const obj = v as Record<string, unknown>;
    return 'text' in obj || 'toolCalls' in obj;
}

export function StepOutputAiAgent({ output }: { output: unknown }) {
    if (!isAiAgentOutput(output)) {
        return (
            <pre className="overflow-x-auto rounded-md bg-muted/10 px-3 py-2.5 font-mono text-xs text-black">
                {formatJsonForDisplay(output) ?? 'null'}
            </pre>
        );
    }

    const toolCalls = Array.isArray(output.toolCalls)
        ? output.toolCalls.filter(isToolCall)
        : [];
    const text = typeof output.text === 'string' ? output.text : null;
    const usage = output.usage && typeof output.usage === 'object'
        ? (output.usage as Record<string, unknown>)
        : null;

    return (
        <div className="flex flex-col gap-3">
            {/* Tool calls */}
            {toolCalls.length > 0 && (
                <div>
                    <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.1em] text-muted">
                        Tool calls ({toolCalls.length})
                    </p>
                    <div className="flex flex-col gap-2">
                        {toolCalls.map((tc, i) => (
                            <div
                                key={i}
                                className="rounded-md border border-border/60 bg-muted/5 px-3 py-2"
                            >
                                <p className="mb-1 font-mono text-xs font-semibold text-primary">
                                    {tc.tool}
                                </p>
                                {tc.args !== undefined && (
                                    <details className="text-xs">
                                        <summary className="cursor-pointer select-none text-muted">
                                            Args
                                        </summary>
                                        <pre className="mt-1 overflow-x-auto font-mono text-xs text-black">
                                            {formatJsonForDisplay(tc.args)}
                                        </pre>
                                    </details>
                                )}
                                {tc.result !== undefined && (
                                    <details className="text-xs">
                                        <summary className="cursor-pointer select-none text-muted">
                                            Result
                                        </summary>
                                        <pre className="mt-1 overflow-x-auto font-mono text-xs text-black">
                                            {formatJsonForDisplay(tc.result)}
                                        </pre>
                                    </details>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Final text */}
            {text !== null && (
                <div>
                    <p className="mb-1 text-xs font-semibold uppercase tracking-[0.1em] text-muted">
                        Response
                    </p>
                    <p className="whitespace-pre-wrap rounded-md bg-muted/10 px-3 py-2.5 text-xs text-black">
                        {text}
                    </p>
                </div>
            )}

            {/* Token usage */}
            {usage && (
                <div>
                    <p className="mb-1 text-xs font-semibold uppercase tracking-[0.1em] text-muted">
                        Token usage
                    </p>
                    <div className="flex flex-wrap gap-4 font-mono text-xs text-muted">
                        {typeof usage.input === 'number' && <span>in: {usage.input}</span>}
                        {typeof usage.output === 'number' && <span>out: {usage.output}</span>}
                    </div>
                </div>
            )}
        </div>
    );
}
