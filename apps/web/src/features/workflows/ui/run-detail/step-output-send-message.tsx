const CHANNEL_LABELS: Record<string, string> = {
    email: 'Email',
    sms: 'SMS',
    whatsapp: 'WhatsApp',
};

function isSendMessageOutput(v: unknown): v is Record<string, unknown> {
    if (typeof v !== 'object' || v === null) return false;
    const obj = v as Record<string, unknown>;
    return 'channel' in obj || 'to' in obj || 'status' in obj || 'stage' in obj;
}

export function StepOutputSendMessage({ output }: { output: unknown }) {
    if (!isSendMessageOutput(output)) {
        return <pre className="overflow-x-auto rounded-md bg-muted/10 px-3 py-2.5 font-mono text-xs text-black">{JSON.stringify(output, null, 2) ?? 'null'}</pre>;
    }

    const isRateLimit = output.stage === 'rate_limit';
    const retryAfterMs = typeof output.retryAfterMs === 'number' ? output.retryAfterMs : null;
    const channel = typeof output.channel === 'string' ? output.channel : null;
    const to = typeof output.to === 'string' ? output.to : null;
    const providerMessageId = typeof output.providerMessageId === 'string' ? output.providerMessageId : null;
    const subject = typeof output.subject === 'string' ? output.subject : null;
    const status = typeof output.status === 'string' ? output.status : null;

    return (
        <div className="flex flex-col gap-2">
            {isRateLimit && (
                <div className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
                    Rate limited
                    {retryAfterMs !== null && (
                        <span className="ml-2 font-mono">
                            retry after {(retryAfterMs / 1000).toFixed(1)}s
                        </span>
                    )}
                </div>
            )}
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs sm:grid-cols-3">
                {channel !== null && (
                    <div>
                        <dt className="mb-0.5 font-semibold uppercase tracking-[0.1em] text-muted">Channel</dt>
                        <dd className="text-black">{CHANNEL_LABELS[channel] ?? channel}</dd>
                    </div>
                )}
                {to !== null && (
                    <div>
                        <dt className="mb-0.5 font-semibold uppercase tracking-[0.1em] text-muted">Recipient</dt>
                        <dd className="font-mono text-black">{to}</dd>
                    </div>
                )}
                {status !== null && (
                    <div>
                        <dt className="mb-0.5 font-semibold uppercase tracking-[0.1em] text-muted">
                            Delivery status
                        </dt>
                        <dd className="text-black">{status}</dd>
                    </div>
                )}
                {subject !== null && (
                    <div className="col-span-full">
                        <dt className="mb-0.5 font-semibold uppercase tracking-[0.1em] text-muted">Subject</dt>
                        <dd className="text-black">{subject}</dd>
                    </div>
                )}
                {providerMessageId !== null && (
                    <div className="col-span-full">
                        <dt className="mb-0.5 font-semibold uppercase tracking-[0.1em] text-muted">
                            Provider message ID
                        </dt>
                        <dd className="break-all font-mono text-black">{providerMessageId}</dd>
                    </div>
                )}
            </dl>
        </div>
    );
}
