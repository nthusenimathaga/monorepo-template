/**
 * Phase 6 step handler unit tests.
 *
 * Covers `fetch_data`, `api_call`, `loop_records`, `create_record`,
 * `update_record`, and `log_event`. Uses the dependency-injection hooks on
 * each handler to stub record I/O and `fetch`, so no live Neon connection
 * is required.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    executeApiCallStep,
    executeCreateRecordStep,
    executeFetchDataStep,
    executeLogEventStep,
    executeLoopRecordsStep,
    executeUpdateRecordStep,
    type StepHandlerDeps,
} from './step-handlers.js';
import { RecordIOError, type Field, type HydratedRecord } from '../data-model/record-io.js';
import type { ToolExecutionRuntime } from '../tools/tool-registry.js';
import type { WorkflowStep } from '../../types/workflow.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function runtime(overrides: Partial<ToolExecutionRuntime> = {}): ToolExecutionRuntime {
    return {
        tenantId: 't_1',
        workflowRunId: 'run_1',
        workflowId: 'wf_1',
        stepKey: 'step_1',
        stepType: 'fetch_data',
        context: {},
        allowedOutboundDomains: [],
        aiAgentPolicy: {} as never,
        tenantDb: {} as never,
        enqueueMessages: async () => ({ successful: 0, failed: 0 }),
        resolveSecret: async () => null,
        ...overrides,
    };
}

function step(type: WorkflowStep['type'], config: Record<string, unknown>): WorkflowStep {
    return { id: 'step_1', type, name: type, config };
}

function makeRecord(id: string, values: Record<string, unknown>): HydratedRecord {
    return {
        id,
        collectionId: 'c_1',
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
        values,
    };
}

const fields: Field[] = [
    {
        id: 'f_name',
        collectionId: 'c_1',
        name: 'name',
        type: 'text',
        required: true,
        createdAt: new Date(),
        updatedAt: new Date(),
    },
    {
        id: 'f_age',
        collectionId: 'c_1',
        name: 'age',
        type: 'number',
        required: false,
        createdAt: new Date(),
        updatedAt: new Date(),
    },
];

// ---------------------------------------------------------------------------
// fetch_data
// ---------------------------------------------------------------------------

test('fetch_data — returns filtered records with count', async () => {
    const rows = [
        makeRecord('r1', { name: 'Alice', age: 30 }),
        makeRecord('r2', { name: 'Bob', age: 25 }),
        makeRecord('r3', { name: 'Carol', age: 40 }),
    ];
    const deps: StepHandlerDeps = {
        resolveCollectionId: async () => 'c_1',
        listHydratedRecords: async () => rows,
    };
    const result = await executeFetchDataStep(
        step('fetch_data', {
            collection: 'customers',
            filter: { match: 'all', rules: [{ field: 'age', op: 'gte', value: 30 }] },
            limit: 100,
            offset: 0,
        }),
        {},
        runtime(),
        deps,
    );
    assert.equal(result.success, true);
    assert.equal(result.output?.count, 2);
    assert.deepEqual(
        (result.output?.records as Array<{ id: string }>).map((r) => r.id),
        ['r1', 'r3'],
    );
});

test('fetch_data — RecordIOError → surfaces code', async () => {
    const deps: StepHandlerDeps = {
        resolveCollectionId: async () => {
            throw new RecordIOError('COLLECTION_NOT_FOUND', 'no such collection');
        },
    };
    const result = await executeFetchDataStep(
        step('fetch_data', { collection: 'missing', limit: 10, offset: 0 }),
        {},
        runtime(),
        deps,
    );
    assert.equal(result.success, false);
    assert.equal(result.error?.code, 'COLLECTION_NOT_FOUND');
});

// ---------------------------------------------------------------------------
// api_call
// ---------------------------------------------------------------------------

test('api_call — GET returns parsed body and sanitizes headers', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
        calls.push({ url: String(input), init: init ?? {} });
        return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: {
                'content-type': 'application/json',
                'set-cookie': 'secret=1',
                'x-trace-id': 'abc',
            },
        });
    };
    const result = await executeApiCallStep(
        step('api_call', {
            url: 'https://api.example.com/users',
            method: 'GET',
            timeoutMs: 1000,
            maxRetries: 0,
            maxResponseBytes: 10_000,
            expectJson: true,
            allowedDomains: ['api.example.com'],
        }),
        {},
        runtime(),
        { fetchImpl, skipBackoff: true },
    );
    assert.equal(result.success, true);
    assert.deepEqual(result.output?.body, { ok: true });
    const headers = result.output?.headers as Record<string, string>;
    assert.equal(headers['set-cookie'], undefined);
    assert.equal(headers['x-trace-id'], 'abc');
    assert.equal(calls.length, 1);
});

test('api_call — injects tenant secret into configured header', async () => {
    let authHeader: string | undefined;
    const fetchImpl: typeof fetch = async (_url, init) => {
        const headers = new Headers(init?.headers ?? {});
        authHeader = headers.get('authorization') ?? undefined;
        return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const result = await executeApiCallStep(
        step('api_call', {
            url: 'https://api.example.com/x',
            method: 'GET',
            timeoutMs: 1000,
            maxRetries: 0,
            maxResponseBytes: 1000,
            expectJson: true,
            secretHeaderName: 'authorization',
            secretKeyRef: 'api.token',
            secretHeaderPrefix: 'Bearer ',
            allowedDomains: ['api.example.com'],
        }),
        {},
        runtime({ resolveSecret: async (k) => (k === 'api.token' ? 'sk_123' : null) }),
        { fetchImpl, skipBackoff: true },
    );
    assert.equal(result.success, true);
    assert.equal(authHeader, 'Bearer sk_123');
});

test('api_call — MISSING_SECRET when secret not set', async () => {
    const result = await executeApiCallStep(
        step('api_call', {
            url: 'https://api.example.com/x',
            method: 'GET',
            timeoutMs: 1000,
            maxRetries: 0,
            maxResponseBytes: 1000,
            expectJson: true,
            secretHeaderName: 'authorization',
            secretKeyRef: 'missing',
            allowedDomains: ['api.example.com'],
        }),
        {},
        runtime(),
        { fetchImpl: async () => new Response(''), skipBackoff: true },
    );
    assert.equal(result.success, false);
    assert.equal(result.error?.code, 'MISSING_SECRET');
});

test('api_call — retries 5xx and eventually succeeds', async () => {
    let attempts = 0;
    const fetchImpl: typeof fetch = async () => {
        attempts++;
        if (attempts < 3) return new Response('boom', { status: 503 });
        return new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
        });
    };
    const result = await executeApiCallStep(
        step('api_call', {
            url: 'https://api.example.com/x',
            method: 'GET',
            timeoutMs: 1000,
            maxRetries: 3,
            maxResponseBytes: 1000,
            expectJson: true,
            allowedDomains: ['api.example.com'],
        }),
        {},
        runtime(),
        { fetchImpl, skipBackoff: true },
    );
    assert.equal(result.success, true);
    assert.equal(result.output?.attempts, 3);
    assert.equal(attempts, 3);
});

test('api_call — rejects unsafe host', async () => {
    const result = await executeApiCallStep(
        step('api_call', {
            url: 'http://localhost:9000/x',
            method: 'GET',
            timeoutMs: 1000,
            maxRetries: 0,
            maxResponseBytes: 1000,
            expectJson: true,
        }),
        {},
        runtime(),
        { fetchImpl: async () => new Response(''), skipBackoff: true },
    );
    assert.equal(result.success, false);
    assert.equal(result.error?.code, 'UNSAFE_URL');
});

test('api_call — rejects domain not in allowlist', async () => {
    const result = await executeApiCallStep(
        step('api_call', {
            url: 'https://evil.example.com/x',
            method: 'GET',
            timeoutMs: 1000,
            maxRetries: 0,
            maxResponseBytes: 1000,
            expectJson: true,
            allowedDomains: ['api.example.com'],
        }),
        {},
        runtime(),
        { fetchImpl: async () => new Response(''), skipBackoff: true },
    );
    assert.equal(result.success, false);
    assert.equal(result.error?.code, 'OUTBOUND_DOMAIN_NOT_ALLOWED');
});

test('api_call — interpolates URL and body from context', async () => {
    let capturedUrl = '';
    let capturedBody = '';
    const fetchImpl: typeof fetch = async (url, init) => {
        capturedUrl = String(url);
        capturedBody = init?.body ? String(init.body) : '';
        return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const result = await executeApiCallStep(
        step('api_call', {
            url: 'https://api.example.com/users/{{user.id}}',
            method: 'POST',
            body: { name: '{{user.name}}', active: true },
            timeoutMs: 1000,
            maxRetries: 0,
            maxResponseBytes: 1000,
            expectJson: true,
            allowedDomains: ['api.example.com'],
        }),
        { user: { id: 'u42', name: 'Alice' } },
        runtime(),
        { fetchImpl, skipBackoff: true },
    );
    assert.equal(result.success, true);
    assert.equal(capturedUrl, 'https://api.example.com/users/u42');
    const body = JSON.parse(capturedBody);
    assert.equal(body.name, 'Alice');
    assert.equal(body.active, true);
});

// ---------------------------------------------------------------------------
// loop_records
// ---------------------------------------------------------------------------

test('loop_records — collection source with maxIterations cap and truncation flag', async () => {
    const rows = Array.from({ length: 5 }, (_, i) => makeRecord(`r${i}`, { n: i }));
    const deps: StepHandlerDeps = {
        resolveCollectionId: async () => 'c_1',
        listHydratedRecords: async () => rows,
    };
    const result = await executeLoopRecordsStep(
        step('loop_records', { collection: 'customers', maxIterations: 3 }),
        {},
        runtime(),
        deps,
    );
    assert.equal(result.success, true);
    assert.equal(result.output?.count, 3);
    assert.equal(result.output?.truncated, true);
});

test('loop_records — itemsPath source reads context array', async () => {
    const result = await executeLoopRecordsStep(
        step('loop_records', { itemsPath: 'fetch.records', maxIterations: 10 }),
        { fetch: { records: [1, 2, 3] } },
        runtime(),
    );
    assert.equal(result.success, true);
    assert.deepEqual(result.output?.items, [1, 2, 3]);
    assert.equal(result.output?.truncated, false);
});

test('loop_records — itemsPath pointing to non-array → INVALID_LOOP_SOURCE', async () => {
    const result = await executeLoopRecordsStep(
        step('loop_records', { itemsPath: 'fetch.records', maxIterations: 10 }),
        { fetch: { records: 'nope' } },
        runtime(),
    );
    assert.equal(result.success, false);
    assert.equal(result.error?.code, 'INVALID_LOOP_SOURCE');
});

// ---------------------------------------------------------------------------
// create_record / update_record
// ---------------------------------------------------------------------------

test('create_record — interpolates templated values and returns hydrated record', async () => {
    let captured: Record<string, unknown> | undefined;
    const deps: StepHandlerDeps = {
        resolveCollectionId: async () => 'c_1',
        listFields: async () => fields,
        createRecord: async (_db, _cid, values) => {
            captured = values;
            return makeRecord('r_new', values);
        },
    };
    const result = await executeCreateRecordStep(
        step('create_record', {
            collection: 'customers',
            values: { name: '{{trigger.name}}', age: '{{trigger.age}}' },
        }),
        { trigger: { name: 'Dana', age: 28 } },
        runtime(),
        deps,
    );
    assert.equal(result.success, true);
    assert.equal(result.output?.recordId, 'r_new');
    // Single-token `{{trigger.age}}` should preserve the original number type.
    assert.deepEqual(captured, { name: 'Dana', age: 28 });
});

test('create_record — REQUIRED_FIELD_MISSING surfaces from underlying service', async () => {
    const deps: StepHandlerDeps = {
        resolveCollectionId: async () => 'c_1',
        listFields: async () => fields,
        createRecord: async () => {
            throw new RecordIOError('REQUIRED_FIELD_MISSING', "Field 'name' is required");
        },
    };
    const result = await executeCreateRecordStep(
        step('create_record', { collection: 'customers', values: {} }),
        {},
        runtime(),
        deps,
    );
    assert.equal(result.success, false);
    assert.equal(result.error?.code, 'REQUIRED_FIELD_MISSING');
});

test('update_record — resolves templated recordId from context', async () => {
    let capturedId = '';
    const deps: StepHandlerDeps = {
        resolveCollectionId: async () => 'c_1',
        listFields: async () => fields,
        updateRecord: async (_db, _cid, recordId, values) => {
            capturedId = recordId;
            return makeRecord(recordId, { name: 'unchanged', ...values });
        },
    };
    const result = await executeUpdateRecordStep(
        step('update_record', {
            collection: 'customers',
            recordId: '{{fetch.recordId}}',
            values: { age: 31 },
        }),
        { fetch: { recordId: 'r_42' } },
        runtime(),
        deps,
    );
    assert.equal(result.success, true);
    assert.equal(capturedId, 'r_42');
    assert.equal(result.output?.recordId, 'r_42');
});

test('update_record — empty templated recordId → INVALID_STEP_CONFIG', async () => {
    const result = await executeUpdateRecordStep(
        step('update_record', {
            collection: 'customers',
            recordId: '{{missing}}',
            values: { age: 1 },
        }),
        {},
        runtime(),
    );
    assert.equal(result.success, false);
    assert.equal(result.error?.code, 'INVALID_STEP_CONFIG');
});

// ---------------------------------------------------------------------------
// log_event
// ---------------------------------------------------------------------------

test('log_event — interpolates message and persists via writer', async () => {
    const captured: Array<{ level: string; message: string; metadata: Record<string, unknown> | null }> = [];
    const result = await executeLogEventStep(
        step('log_event', {
            level: 'warn',
            message: 'user {{user.name}} updated',
            data: { id: '{{user.id}}' },
        }),
        { user: { name: 'Alice', id: 'u_1' } },
        runtime(),
        {
            writeWorkflowLog: async (_r, entry) => {
                captured.push(entry);
            },
        },
    );
    assert.equal(result.success, true);
    assert.equal(captured.length, 1);
    assert.equal(captured[0]!.level, 'warn');
    assert.equal(captured[0]!.message, 'user Alice updated');
    assert.deepEqual(captured[0]!.metadata, { id: 'u_1' });
});

test('log_event — writer failure does not fail the step', async () => {
    const result = await executeLogEventStep(
        step('log_event', { level: 'info', message: 'hi' }),
        {},
        runtime(),
        {
            writeWorkflowLog: async () => {
                throw new Error('db down');
            },
        },
    );
    assert.equal(result.success, true);
});
