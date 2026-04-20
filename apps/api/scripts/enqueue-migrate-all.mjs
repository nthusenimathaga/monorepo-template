// One-off: enqueue a schema-migrate job for ALL tenants at targetVersion.
// Usage: node apps/api/scripts/enqueue-migrate-all.mjs [targetVersion]
import 'dotenv/config';
import { Queue, QueueEvents } from 'bullmq';

const targetVersion = Number(process.argv[2] ?? 9);

const connection = {
    host: process.env.REDIS_HOST ?? '127.0.0.1',
    port: Number(process.env.REDIS_PORT ?? 6379),
    password: process.env.REDIS_PASSWORD || undefined,
    db: Number(process.env.REDIS_DB ?? 0),
};

const queue = new Queue('schema-migrate', { connection });
const events = new QueueEvents('schema-migrate', { connection });
await events.waitUntilReady();

const job = await queue.add('migrate', { targetVersion });
console.log(`Enqueued job ${job.id} (targetVersion=${targetVersion}). Waiting for completion...`);

try {
    const result = await job.waitUntilFinished(events, 5 * 60_000);
    console.log('Result:', JSON.stringify(result, null, 2));
} catch (err) {
    console.error('Job failed or timed out:', err);
    process.exitCode = 1;
} finally {
    await events.close();
    await queue.close();
}
