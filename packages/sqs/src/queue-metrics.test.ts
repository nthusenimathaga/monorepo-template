import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { exceedsThreshold, getQueueDepth, type QueueAttributesClient } from './queue-metrics.js';

function mockClient(
    urlToAttrs: Record<string, Record<string, string> | Error>,
): { client: QueueAttributesClient; calls: string[] } {
    const calls: string[] = [];
    const client: QueueAttributesClient = {
        send: (async (cmd: unknown) => {
            const input = (cmd as { input?: { QueueUrl?: string } }).input ?? {};
            const url = input.QueueUrl ?? '';
            calls.push(url);
            const out = urlToAttrs[url];
            if (out instanceof Error) throw out;
            return { Attributes: out };
        }) as unknown as QueueAttributesClient['send'],
    };
    return { client, calls };
}

describe('getQueueDepth', () => {
    it('reads primary depth attributes and normalises to numbers', async () => {
        const { client, calls } = mockClient({
            'https://sqs/primary': {
                ApproximateNumberOfMessages: '42',
                ApproximateNumberOfMessagesNotVisible: '7',
                ApproximateNumberOfMessagesDelayed: '0',
            },
        });
        const snap = await getQueueDepth(client, { primaryQueueUrl: 'https://sqs/primary' });
        assert.deepEqual(snap.primary, { approximate: 42, inFlight: 7, delayed: 0 });
        assert.equal(snap.dlq, null);
        assert.deepEqual(calls, ['https://sqs/primary']);
    });

    it('fetches DLQ depth when url is provided', async () => {
        const { client } = mockClient({
            'https://sqs/primary': {
                ApproximateNumberOfMessages: '5',
                ApproximateNumberOfMessagesNotVisible: '0',
                ApproximateNumberOfMessagesDelayed: '0',
            },
            'https://sqs/dlq': {
                ApproximateNumberOfMessages: '3',
                ApproximateNumberOfMessagesNotVisible: '0',
                ApproximateNumberOfMessagesDelayed: '0',
            },
        });
        const snap = await getQueueDepth(client, {
            primaryQueueUrl: 'https://sqs/primary',
            dlqUrl: 'https://sqs/dlq',
        });
        assert.equal(snap.dlq?.approximate, 3);
    });

    it('returns null DLQ depth when the DLQ fetch fails', async () => {
        const { client } = mockClient({
            'https://sqs/primary': {
                ApproximateNumberOfMessages: '1',
                ApproximateNumberOfMessagesNotVisible: '0',
                ApproximateNumberOfMessagesDelayed: '0',
            },
            'https://sqs/dlq': new Error('AccessDenied'),
        });
        const snap = await getQueueDepth(client, {
            primaryQueueUrl: 'https://sqs/primary',
            dlqUrl: 'https://sqs/dlq',
        });
        assert.equal(snap.dlq, null);
    });

    it('throws when the primary fetch fails', async () => {
        const { client } = mockClient({
            'https://sqs/primary': new Error('Throttled'),
        });
        await assert.rejects(
            () => getQueueDepth(client, { primaryQueueUrl: 'https://sqs/primary' }),
            /Throttled/,
        );
    });

    it('handles missing attributes gracefully', async () => {
        const { client } = mockClient({ 'https://sqs/primary': {} });
        const snap = await getQueueDepth(client, { primaryQueueUrl: 'https://sqs/primary' });
        assert.deepEqual(snap.primary, { approximate: 0, inFlight: 0, delayed: 0 });
    });
});

describe('exceedsThreshold', () => {
    const snap = {
        primary: { approximate: 50, inFlight: 10, delayed: 0 },
        dlq: { approximate: 5, inFlight: 0, delayed: 0 },
    };

    it('does not breach when thresholds are above observed values', () => {
        const out = exceedsThreshold(snap, { primaryBacklog: 1_000, dlqMessages: 100 });
        assert.equal(out.breached, false);
        assert.deepEqual(out.reasons, []);
    });

    it('breaches on primary backlog (approximate + inFlight)', () => {
        const out = exceedsThreshold(snap, { primaryBacklog: 60 });
        assert.equal(out.breached, true);
        assert.match(out.reasons[0]!, /primary backlog 60/);
    });

    it('breaches on DLQ depth', () => {
        const out = exceedsThreshold(snap, { dlqMessages: 5 });
        assert.equal(out.breached, true);
        assert.match(out.reasons[0]!, /dlq depth 5/);
    });

    it('ignores dlq threshold when no dlq present', () => {
        const out = exceedsThreshold({ primary: snap.primary, dlq: null }, { dlqMessages: 1 });
        assert.equal(out.breached, false);
    });
});
