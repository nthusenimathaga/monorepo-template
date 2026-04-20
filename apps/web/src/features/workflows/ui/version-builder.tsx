import { useState } from 'react';
import { Button, Card } from '@heroui/react';
import { useNavigate } from '@tanstack/react-router';
import { apiClient } from '#/lib/api/core/client';
import { getApiErrorMessage } from '#/lib/api/core/errors';
import { ThemedAlert } from '#/features/auth/ui/themed-alert';
import { usePermissions } from '#/features/auth/model/use-permissions';
import { Forbidden } from '#/features/auth/ui/forbidden';
import { validateDag } from '../lib/dag-validator';

const PLACEHOLDER = JSON.stringify(
    {
        steps: [
            {
                id: 'step_1',
                type: 'ai_agent',
                name: 'Greet the user',
                config: { model: 'gpt-4o', prompt: 'Hello!' },
            },
        ],
    },
    null,
    2,
);

export function VersionBuilder({ workflowId }: { workflowId: string }) {
    const navigate = useNavigate();
    const { has } = usePermissions();
    const canSave = has('workflows:create');

    const [dagText, setDagText] = useState('');
    const [parseError, setParseError] = useState<string | null>(null);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);

    if (!canSave) {
        return <Forbidden message="You need the workflows:create permission to author new versions." />;
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setParseError(null);
        setSubmitError(null);

        let dag: unknown;
        try {
            dag = JSON.parse(dagText);
        } catch {
            setParseError('Invalid JSON — fix the syntax errors and try again.');
            return;
        }

        const validation = validateDag(dag);
        if (!validation.ok) {
            setParseError(validation.error);
            return;
        }

        setSubmitting(true);
        try {
            await apiClient.createVersion(workflowId, dag);
            void navigate({ to: '/workflows/$workflowId', params: { workflowId } });
        } catch (error) {
            setSubmitError(getApiErrorMessage(error, 'Unable to save the new version. Please try again.'));
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="font-display text-3xl font-extrabold text-black">New version</h1>
                <Button
                    variant="outline"
                    className="w-fit"
                    onPress={() => void navigate({ to: '/workflows/$workflowId', params: { workflowId } })}
                >
                    Cancel
                </Button>
            </div>

            {submitError && (
                <ThemedAlert status="danger" title="Save failed" description={submitError} />
            )}

            <Card className="border border-border/80 bg-surface p-5 sm:p-6">
                <Card.Header className="p-0 pb-4">
                    <Card.Title className="text-base font-semibold text-black">DAG definition</Card.Title>
                    <Card.Description className="mt-1 text-sm text-muted">
                        Paste or write a valid JSON object that describes the workflow DAG. The new
                        version will be saved as a <span className="font-medium">draft</span>.
                    </Card.Description>
                </Card.Header>

                <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4">
                    <div className="flex flex-col gap-1.5">
                        <label
                            htmlFor="dag-input"
                            className="text-xs font-semibold uppercase tracking-[0.12em] text-muted"
                        >
                            DAG JSON
                        </label>
                        <textarea
                            id="dag-input"
                            value={dagText}
                            onChange={(e) => {
                                setDagText(e.target.value);
                                if (parseError) setParseError(null);
                            }}
                            placeholder={PLACEHOLDER}
                            rows={18}
                            spellCheck={false}
                            className={[
                                'w-full resize-y rounded-lg border bg-background px-3 py-2.5 font-mono text-sm text-black',
                                'placeholder:text-muted/50 focus:outline-none focus:ring-2 focus:ring-primary/40',
                                parseError
                                    ? 'border-danger/60 focus:ring-danger/40'
                                    : 'border-border/80',
                            ].join(' ')}
                            required
                            aria-describedby={parseError ? 'dag-error' : undefined}
                        />
                        {parseError && (
                            <p id="dag-error" className="text-xs text-danger">
                                {parseError}
                            </p>
                        )}
                    </div>

                    <div className="flex justify-end gap-3 pt-2">
                        <Button
                            type="submit"
                            variant="primary"
                            isLoading={submitting}
                            isDisabled={submitting || dagText.trim() === ''}
                        >
                            {submitting ? 'Saving…' : 'Save as draft'}
                        </Button>
                    </div>
                </form>
            </Card>
        </div>
    );
}
