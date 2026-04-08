/**
 * Quick SQS connectivity test.
 * Sends one message to the workflow queue, receives it back, then deletes it.
 *
 * Run from the monorepo root:
 *   node scripts/test-sqs.mjs
 */

import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    SQSClient,
    SendMessageCommand,
    ReceiveMessageCommand,
    DeleteMessageCommand,
} from '@aws-sdk/client-sqs';

// Walk up from cwd until we find a .env with AWS_REGION, or fall back to cwd
import { existsSync } from 'node:fs';

function findEnvFile() {
    let dir = process.cwd();
    for (let i = 0; i < 5; i++) {
        const candidate = path.join(dir, '.env');
        if (existsSync(candidate)) return candidate;
        dir = path.dirname(dir);
    }
    return path.join(process.cwd(), '.env');
}

const envFile = findEnvFile();
dotenv.config({ path: envFile });
console.log('Using .env:', envFile);

const required = ['AWS_REGION', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'SQS_WORKFLOW_QUEUE_URL'];
for (const key of required) {
    if (!process.env[key]) {
        console.error(`❌  Missing env var: ${key}`);
        process.exit(1);
    }
}

const client = new SQSClient({ region: process.env.AWS_REGION });
const queueUrl = process.env.SQS_WORKFLOW_QUEUE_URL;

const testMessage = {
    tenantId: 'test-tenant-001',
    workflowRunId: 'test-run-' + Date.now(),
    stepKey: 'step_1',
    stepType: 'http',
    attempt: 1,
    context: { trigger: { test: true } },
};

console.log('\n1. Sending test message...');
console.log('   tenantId (MessageGroupId):', testMessage.tenantId);

const sendResult = await client.send(
    new SendMessageCommand({
        QueueUrl: queueUrl,
        MessageBody: JSON.stringify(testMessage),
        MessageGroupId: testMessage.tenantId,
        MessageAttributes: {
            tenantId: { DataType: 'String', StringValue: testMessage.tenantId },
            workflowRunId: { DataType: 'String', StringValue: testMessage.workflowRunId },
            stepKey: { DataType: 'String', StringValue: testMessage.stepKey },
        },
    }),
);
console.log('✅  Sent. MessageId:', sendResult.MessageId);

console.log('\n2. Receiving message back (up to 5s wait)...');
const receiveResult = await client.send(
    new ReceiveMessageCommand({
        QueueUrl: queueUrl,
        MaxNumberOfMessages: 1,
        WaitTimeSeconds: 5,
        MessageAttributeNames: ['All'],
    }),
);

const messages = receiveResult.Messages ?? [];
if (messages.length === 0) {
    console.error('❌  No messages received. Check queue URL, IAM permissions, and region.');
    process.exit(1);
}

const received = messages[0];
const body = JSON.parse(received.Body);
console.log('✅  Received. MessageId:', received.MessageId);
console.log('   tenantId from body:', body.tenantId);
console.log('   tenantId attribute:', received.MessageAttributes?.tenantId?.StringValue);

console.log('\n3. Deleting message...');
await client.send(
    new DeleteMessageCommand({
        QueueUrl: queueUrl,
        ReceiptHandle: received.ReceiptHandle,
    }),
);
console.log('✅  Deleted.');

console.log('\n✅  All checks passed. Queue is connected and working.\n');
