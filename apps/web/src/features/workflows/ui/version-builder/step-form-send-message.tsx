import { useState } from 'react';
import { Input, Label, TextField } from '@heroui/react';

type Channel = 'email' | 'sms' | 'whatsapp';
type WaMessageType = 'text' | 'template' | 'media';
type WaMediaType = 'image' | 'document' | 'video' | 'audio';

interface StepFormSendMessageProps {
    config: Record<string, unknown>;
    onChange: (config: Record<string, unknown>) => void;
    issues?: Map<string, string>;
    disabled?: boolean;
}

function str(v: unknown, fallback = ''): string {
    return typeof v === 'string' ? v : fallback;
}

const CHANNELS: { value: Channel; label: string }[] = [
    { value: 'email', label: 'Email' },
    { value: 'sms', label: 'SMS' },
    { value: 'whatsapp', label: 'WhatsApp' },
];

const WA_MESSAGE_TYPES: { value: WaMessageType; label: string }[] = [
    { value: 'text', label: 'Text (24h window)' },
    { value: 'template', label: 'Template (proactive)' },
    { value: 'media', label: 'Media' },
];

const WA_MEDIA_TYPES: WaMediaType[] = ['image', 'document', 'video', 'audio'];

export function StepFormSendMessage({
    config,
    onChange,
    issues,
    disabled,
}: StepFormSendMessageProps) {
    const [useTemplate, setUseTemplate] = useState(
        Boolean(config.templateId ?? config.templateKey),
    );

    const set = (key: string, value: unknown) => onChange({ ...config, [key]: value });
    const channel = (config.channel as Channel | undefined) ?? 'email';
    const waType = (config.messageType as WaMessageType | undefined) ?? 'text';

    const switchChannel = (next: Channel) => {
        // Clear channel-specific fields on channel switch
        const base: Record<string, unknown> = {
            ...config,
            channel: next,
            messageType: undefined,
            templateName: undefined,
            languageCode: undefined,
            variables: undefined,
            mediaType: undefined,
            mediaUrl: undefined,
            caption: undefined,
            filename: undefined,
        };
        if (next !== 'email') {
            delete base.subject;
            delete base.htmlBody;
        }
        onChange(base);
        setUseTemplate(false);
    };

    const err = (field: string) => issues?.get(`config.${field}`);

    return (
        <div className="flex flex-col gap-4">
            {/* Channel picker */}
            <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Channel
                </span>
                <div className="inline-flex rounded-lg border border-border/90 bg-background p-0.5">
                    {CHANNELS.map(({ value, label }) => (
                        <button
                            key={value}
                            type="button"
                            disabled={disabled}
                            onClick={() => switchChannel(value)}
                            className={`rounded-md px-4 py-1.5 text-xs font-semibold transition ${channel === value
                                    ? 'bg-primary text-primary-foreground shadow-sm'
                                    : 'text-muted hover:text-foreground'
                                } disabled:cursor-not-allowed disabled:opacity-50`}
                        >
                            {label}
                        </button>
                    ))}
                </div>
                {err('channel') && <p className="text-xs text-danger">{err('channel')}</p>}
            </div>

            {/* Recipient */}
            <TextField isDisabled={disabled} isInvalid={Boolean(err('to'))}>
                <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                    To <span className="text-danger">*</span>
                    {channel === 'sms' && (
                        <span className="ml-1 font-normal text-muted/70">
                            (E.164 or {'{{template}}'}){' '}
                        </span>
                    )}
                </Label>
                <Input
                    className="border-border/90 bg-surface"
                    placeholder={
                        channel === 'email'
                            ? 'user@example.com or {{trigger.email}}'
                            : '+27821234567 or {{trigger.phone}}'
                    }
                    value={str(config.to)}
                    onChange={(e) => set('to', e.target.value)}
                />
                {err('to') && <p className="mt-0.5 text-xs text-danger">{err('to')}</p>}
            </TextField>

            {/* Email subject */}
            {channel === 'email' && (
                <TextField isDisabled={disabled} isInvalid={Boolean(err('subject'))}>
                    <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                        Subject
                    </Label>
                    <Input
                        className="border-border/90 bg-surface"
                        placeholder="Your account update"
                        value={str(config.subject)}
                        onChange={(e) => set('subject', e.target.value)}
                    />
                    {err('subject') && (
                        <p className="mt-0.5 text-xs text-danger">{err('subject')}</p>
                    )}
                </TextField>
            )}

            {/* email / sms: body vs template */}
            {channel !== 'whatsapp' && (
                <>
                    <div className="flex items-center gap-3">
                        <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                            Content source
                        </span>
                        <div className="inline-flex rounded-lg border border-border/90 bg-background p-0.5">
                            {(['inline', 'template'] as const).map((mode) => (
                                <button
                                    key={mode}
                                    type="button"
                                    disabled={disabled}
                                    onClick={() => {
                                        setUseTemplate(mode === 'template');
                                        if (mode === 'inline') {
                                            onChange({
                                                ...config,
                                                templateId: undefined,
                                                templateKey: undefined,
                                            });
                                        } else {
                                            onChange({ ...config, body: undefined });
                                        }
                                    }}
                                    className={`rounded-md px-3 py-1 text-xs font-semibold transition ${(useTemplate ? 'template' : 'inline') === mode
                                            ? 'bg-primary text-primary-foreground shadow-sm'
                                            : 'text-muted hover:text-foreground'
                                        } disabled:cursor-not-allowed disabled:opacity-50`}
                                >
                                    {mode === 'inline' ? 'Inline body' : 'Template'}
                                </button>
                            ))}
                        </div>
                    </div>

                    {!useTemplate ? (
                        <div className="flex flex-col gap-1.5">
                            <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                Body <span className="text-danger">*</span>
                            </label>
                            <textarea
                                disabled={disabled}
                                className={`min-h-[100px] w-full rounded-lg border bg-surface px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60 ${err('body') ? 'border-danger' : 'border-border/90'
                                    }`}
                                placeholder="Hello {{trigger.name}}, …"
                                value={str(config.body)}
                                onChange={(e) => set('body', e.target.value)}
                            />
                            {err('body') && (
                                <p className="text-xs text-danger">{err('body')}</p>
                            )}
                            {channel === 'email' && (
                                <div className="mt-2 flex flex-col gap-1.5">
                                    <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                        HTML body (optional)
                                    </label>
                                    <textarea
                                        disabled={disabled}
                                        className="min-h-[80px] w-full rounded-lg border border-border/90 bg-surface px-3 py-2 font-mono text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60"
                                        placeholder="<p>Hello {{trigger.name}}</p>"
                                        value={str(config.htmlBody)}
                                        onChange={(e) =>
                                            set('htmlBody', e.target.value || undefined)
                                        }
                                    />
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="grid gap-3 sm:grid-cols-2">
                            <TextField isDisabled={disabled}>
                                <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                    Template ID (UUID)
                                </Label>
                                <Input
                                    className="border-border/90 bg-surface"
                                    placeholder="uuid"
                                    value={str(config.templateId)}
                                    onChange={(e) =>
                                        set('templateId', e.target.value || undefined)
                                    }
                                />
                            </TextField>
                            <TextField isDisabled={disabled}>
                                <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                    Template key
                                </Label>
                                <Input
                                    className="border-border/90 bg-surface"
                                    placeholder="welcome_email"
                                    value={str(config.templateKey)}
                                    onChange={(e) =>
                                        set('templateKey', e.target.value || undefined)
                                    }
                                />
                            </TextField>
                        </div>
                    )}
                </>
            )}

            {/* WhatsApp */}
            {channel === 'whatsapp' && (
                <>
                    <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                            Message type <span className="text-danger">*</span>
                        </span>
                        <div className="inline-flex rounded-lg border border-border/90 bg-background p-0.5">
                            {WA_MESSAGE_TYPES.map(({ value, label }) => (
                                <button
                                    key={value}
                                    type="button"
                                    disabled={disabled}
                                    onClick={() => set('messageType', value)}
                                    className={`rounded-md px-3 py-1 text-xs font-semibold transition ${waType === value
                                            ? 'bg-primary text-primary-foreground shadow-sm'
                                            : 'text-muted hover:text-foreground'
                                        } disabled:cursor-not-allowed disabled:opacity-50`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                        {err('messageType') && (
                            <p className="text-xs text-danger">{err('messageType')}</p>
                        )}
                    </div>

                    {waType === 'text' && (
                        <div className="flex flex-col gap-1.5">
                            <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                Body <span className="text-danger">*</span>
                            </label>
                            <textarea
                                disabled={disabled}
                                className={`min-h-[100px] w-full rounded-lg border bg-surface px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-60 ${err('body') ? 'border-danger' : 'border-border/90'
                                    }`}
                                placeholder="Hello {{trigger.name}}"
                                value={str(config.body)}
                                onChange={(e) => set('body', e.target.value)}
                            />
                            {err('body') && (
                                <p className="text-xs text-danger">{err('body')}</p>
                            )}
                        </div>
                    )}

                    {waType === 'template' && (
                        <div className="grid gap-3 sm:grid-cols-2">
                            <TextField
                                isDisabled={disabled}
                                isInvalid={Boolean(err('templateName'))}
                            >
                                <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                    Template name <span className="text-danger">*</span>
                                </Label>
                                <Input
                                    className="border-border/90 bg-surface"
                                    placeholder="hello_world"
                                    value={str(config.templateName)}
                                    onChange={(e) => set('templateName', e.target.value)}
                                />
                                {err('templateName') && (
                                    <p className="mt-0.5 text-xs text-danger">
                                        {err('templateName')}
                                    </p>
                                )}
                            </TextField>
                            <TextField
                                isDisabled={disabled}
                                isInvalid={Boolean(err('languageCode'))}
                            >
                                <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                    Language code <span className="text-danger">*</span>
                                </Label>
                                <Input
                                    className="border-border/90 bg-surface"
                                    placeholder="en_US"
                                    value={str(config.languageCode)}
                                    onChange={(e) => set('languageCode', e.target.value)}
                                />
                                {err('languageCode') && (
                                    <p className="mt-0.5 text-xs text-danger">
                                        {err('languageCode')}
                                    </p>
                                )}
                            </TextField>
                        </div>
                    )}

                    {waType === 'media' && (
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div className="flex flex-col gap-1.5">
                                <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                    Media type <span className="text-danger">*</span>
                                </label>
                                <select
                                    disabled={disabled}
                                    className="h-10 rounded-lg border border-border/90 bg-surface px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                                    value={str(config.mediaType)}
                                    onChange={(e) => set('mediaType', e.target.value)}
                                >
                                    <option value="">Select…</option>
                                    {WA_MEDIA_TYPES.map((t) => (
                                        <option key={t} value={t}>
                                            {t}
                                        </option>
                                    ))}
                                </select>
                                {err('mediaType') && (
                                    <p className="text-xs text-danger">{err('mediaType')}</p>
                                )}
                            </div>
                            <TextField
                                isDisabled={disabled}
                                isInvalid={Boolean(err('mediaUrl'))}
                            >
                                <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                    Media URL <span className="text-danger">*</span>
                                </Label>
                                <Input
                                    className="border-border/90 bg-surface"
                                    placeholder="https://example.com/image.png"
                                    value={str(config.mediaUrl)}
                                    onChange={(e) => set('mediaUrl', e.target.value)}
                                />
                                {err('mediaUrl') && (
                                    <p className="mt-0.5 text-xs text-danger">
                                        {err('mediaUrl')}
                                    </p>
                                )}
                            </TextField>
                            <TextField isDisabled={disabled}>
                                <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                    Caption
                                </Label>
                                <Input
                                    className="border-border/90 bg-surface"
                                    value={str(config.caption)}
                                    onChange={(e) =>
                                        set('caption', e.target.value || undefined)
                                    }
                                />
                            </TextField>
                            <TextField isDisabled={disabled}>
                                <Label className="text-xs font-semibold uppercase tracking-wide text-muted">
                                    Filename (documents)
                                </Label>
                                <Input
                                    className="border-border/90 bg-surface"
                                    value={str(config.filename)}
                                    onChange={(e) =>
                                        set('filename', e.target.value || undefined)
                                    }
                                />
                            </TextField>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
