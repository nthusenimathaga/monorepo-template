import { formatJsonForDisplay } from '../../lib/redact';

const BODY_TRUNCATE_CHARS = 4000;

function isApiCallOutput(v: unknown): v is Record<string, unknown> {
    if (typeof v !== 'object' || v === null) return false;
    const obj = v as Record<string, unknown>;
    return 'status' in obj || 'headers' in obj || 'body' in obj;
}

function statusTone(status: number): string {
    if (status < 300) return 'text-success';
    if (status < 400) return 'text-warning';
    return 'text-danger';
}

export function StepOutputApiCall({ output }: { output: unknown }) {
    if (!isApiCallOutput(output)) {
        return (
            <pre className="overflow-x-auto rounded-md bg-muted/10 px-3 py-2.5 font-mono text-xs text-black">
                {formatJsonForDisplay(output) ?? 'null'}
            </pre>
        );
    }

    const status = typeof output.status === 'number' ? output.status : null;
    const headers = output.headers && typeof output.headers === 'object'
        ? (output.headers as Record<string, string>)
        : null;
    const body = output.body;
    const attempts = typeof output.attempts === 'number' ? output.attempts : null;

    // Truncate body display to avoid enormous JSON blobs.
    let bodyDisplay: string | null = null;
    let truncated = false;
    if (body !== undefined) {
        const full = formatJsonForDisplay(body) ?? 'null';
        if (full.length > BODY_TRUNCATE_CHARS) {
            bodyDisplay = full.slice(0, BODY_TRUNCATE_CHARS) + '\n… [truncated]';
            truncated = true;
        } else {
            bodyDisplay = full;
        }
    }

    return (
        <div className="flex flex-col gap-3">
            {/* Status line */}
            <div className="flex items-center gap-4">
                {status !== null && (
                    <span className={`font-mono text-sm font-bold ${statusTone(status)}`}>
                        HTTP {status}
                    </span>
                )}
                {attempts !== null && attempts > 1 && (
                    <span className="text-xs text-muted">{attempts} attempt{attempts !== 1 ? 's' : ''}</span>
                )}
            </div>

            {/* Headers */}
            {headers && Object.keys(headers).length > 0 && (
                <details>
                    <summary className="cursor-pointer select-none text-xs font-semibold uppercase tracking-[0.1em] text-muted">
                        Response headers ({Object.keys(headers).length})
                    </summary>
                    <div className="mt-1.5 flex flex-col gap-0.5 font-mono text-xs">
                        {Object.entries(headers).map(([k, v]) => (
                            <div key={k} className="flex gap-2">
                                <span className="shrink-0 text-muted">{k}:</span>
                                <span className="break-all text-black">{v}</span>
                            </div>
                        ))}
                    </div>
                </details>
            )}

            {/* Body */}
            {bodyDisplay !== null && (
                <div>
                    <p className="mb-1 text-xs font-semibold uppercase tracking-[0.1em] text-muted">
                        Body{truncated ? ' (truncated)' : ''}
                    </p>
                    <pre className="overflow-x-auto rounded-md bg-muted/10 px-3 py-2.5 font-mono text-xs text-black">
                        {bodyDisplay}
                    </pre>
                </div>
            )}
        </div>
    );
}
