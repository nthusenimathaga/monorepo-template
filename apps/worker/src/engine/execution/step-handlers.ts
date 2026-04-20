/**
 * Phase 6 step handlers: `fetch_data`, `api_call`, `loop_records`,
 * `create_record`, `update_record`, `log_event`.
 *
 * Each handler is intentionally small and self-contained — they share the
 * `{ step, context, runtime }` signature used by `executeStep` so new
 * handlers can be slotted into the executor switch without surgery.
 *
 * Keep runtime side-effects minimal: handlers either query the tenant DB
 * (through `runtime.tenantDb`) or call outbound HTTP through `fetch`. They
 * never touch control-plane state.
 */

import { randomUUID } from 'node:crypto';
import { tenantSchema } from '@neon-monorepo/db';
import type { StepConditionOperator } from '@neon-monorepo/workflow-contracts';
import type { WorkflowStep, StepExecutionResult } from '../../types/workflow.js';
import type { ToolExecutionRuntime } from '../tools/tool-registry.js';
import { logger } from '../../config/logger.js';
import {
    RecordIOError,
    createRecord as dmCreateRecord,
    evaluateFilter,
    listFields,
    listHydratedRecords,
    resolveCollectionId,
    updateRecord as dmUpdateRecord,
    type FilterRule,
    type HydratedRecord,
} from '../data-model/record-io.js';
import { interpolateTemplate, interpolateValues, readPath } from './template.js';

type StepResult = StepExecutionResult;

/**
 * Optional dependency hooks for tests. Handlers fall back to the real
 * implementations when entries are omitted; unit tests override the subset
 * they need (record I/O, HTTP fetch) without standing up a Neon database.
 */
export interface StepHandlerDeps {
    resolveCollectionId?: typeof resolveCollectionId;
    listFields?: typeof listFields;
    listHydratedRecords?: typeof listHydratedRecords;
    createRecord?: typeof dmCreateRecord;
    updateRecord?: typeof dmUpdateRecord;
    /** Override the global `fetch` used by `api_call` (AbortSignal supported). */
    fetchImpl?: typeof fetch;
    /** Override workflow_logs writer used by `log_event`. */
    writeWorkflowLog?: (
        runtime: ToolExecutionRuntime,
        entry: { level: string; message: string; metadata: Record<string, unknown> | null },
    ) => Promise<void>;
    /** Skip jitter sleep in `api_call` retries. */
    skipBackoff?: boolean;
}

// ---------------------------------------------------------------------------
// fetch_data
// ---------------------------------------------------------------------------

interface FetchDataConfig {
    collection: string;
    filter?: { match: 'all' | 'any'; rules: Array<{ field: string; op: StepConditionOperator; value?: unknown }> };
    limit: number;
    offset: number;
    orderBy?: { field: string; direction: 'asc' | 'desc' };
}

export async function executeFetchDataStep(
    step: WorkflowStep,
    _context: Record<string, unknown>,
    runtime: ToolExecutionRuntime,
    deps: StepHandlerDeps = {},
): Promise<StepResult> {
    const cfg = step.config as unknown as FetchDataConfig;
    if (!cfg || typeof cfg.collection !== 'string') {
        return invalidConfig('fetch_data', 'collection is required');
    }

    const resolveCid = deps.resolveCollectionId ?? resolveCollectionId;
    const listHydrated = deps.listHydratedRecords ?? listHydratedRecords;

    try {
        const collectionId = await resolveCid(runtime.tenantDb, cfg.collection);
        const direction = cfg.orderBy?.direction ?? 'desc';
        const rawRecords = await listHydrated(runtime.tenantDb, collectionId, {
            limit: cfg.limit ?? 100,
            offset: cfg.offset ?? 0,
            orderDirection: direction,
        });

        let records = rawRecords;
        if (cfg.filter && cfg.filter.rules.length > 0) {
            const rules: FilterRule[] = cfg.filter.rules;
            records = rawRecords.filter((r) => evaluateFilter(r.values, rules, cfg.filter!.match));
        }

        return {
            success: true,
            output: {
                collection: cfg.collection,
                count: records.length,
                records: records.map(serializeRecord),
            },
        };
    } catch (err) {
        return fromRecordIOError('fetch_data', err);
    }
}

// ---------------------------------------------------------------------------
// api_call
// ---------------------------------------------------------------------------

interface ApiCallConfig {
    url: string;
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    headers?: Record<string, string>;
    query?: Record<string, string | number | boolean>;
    body?: Record<string, unknown> | string;
    secretHeaderName?: string;
    secretKeyRef?: string;
    secretHeaderPrefix?: string;
    timeoutMs: number;
    maxRetries: number;
    maxResponseBytes: number;
    allowedDomains?: string[];
    expectJson: boolean;
}

export async function executeApiCallStep(
    step: WorkflowStep,
    context: Record<string, unknown>,
    runtime: ToolExecutionRuntime,
    deps: StepHandlerDeps = {},
): Promise<StepResult> {
    const cfg = step.config as unknown as ApiCallConfig;
    if (!cfg || typeof cfg.url !== 'string') {
        return invalidConfig('api_call', 'url is required');
    }

    const renderedUrl = interpolateTemplate(cfg.url, context);
    let url: URL;
    try {
        url = new URL(renderedUrl);
    } catch {
        return {
            success: false,
            error: { code: 'INVALID_URL', message: `api_call received invalid URL: ${renderedUrl}` },
        };
    }

    const protocol = url.protocol.toLowerCase();
    if (protocol !== 'http:' && protocol !== 'https:') {
        return {
            success: false,
            error: { code: 'UNSAFE_URL', message: 'Only http and https are allowed' },
        };
    }
    if (isDisallowedHost(url.hostname)) {
        return {
            success: false,
            error: { code: 'UNSAFE_URL', message: `Host not allowed: ${url.hostname}` },
        };
    }
    const domainAllowlist = cfg.allowedDomains ?? runtime.allowedOutboundDomains ?? [];
    if (domainAllowlist.length > 0 && !domainAllowlist.includes(url.hostname.toLowerCase())) {
        return {
            success: false,
            error: {
                code: 'OUTBOUND_DOMAIN_NOT_ALLOWED',
                message: `Domain not in allowlist: ${url.hostname}`,
            },
        };
    }

    if (cfg.query) {
        for (const [k, v] of Object.entries(cfg.query)) {
            url.searchParams.set(k, interpolateTemplate(String(v), context));
        }
    }

    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(cfg.headers ?? {})) {
        headers[k] = interpolateTemplate(v, context);
    }
    if (cfg.secretHeaderName && cfg.secretKeyRef) {
        const secret = await runtime.resolveSecret(cfg.secretKeyRef);
        if (!secret) {
            return {
                success: false,
                error: {
                    code: 'MISSING_SECRET',
                    message: `Tenant secret not set: ${cfg.secretKeyRef}`,
                },
            };
        }
        headers[cfg.secretHeaderName] = `${cfg.secretHeaderPrefix ?? ''}${secret}`;
    }

    let body: string | undefined;
    if (cfg.body !== undefined && cfg.body !== null) {
        if (typeof cfg.body === 'string') {
            body = interpolateTemplate(cfg.body, context);
        } else {
            const rendered = interpolateValues(cfg.body, context);
            body = JSON.stringify(rendered);
            if (!headers['Content-Type'] && !headers['content-type']) {
                headers['Content-Type'] = 'application/json';
            }
        }
    }

    const maxRetries = cfg.maxRetries ?? 2;
    let attempt = 0;
    let lastError: unknown;
    const fetchImpl = deps.fetchImpl ?? fetch;
    while (attempt <= maxRetries) {
        attempt++;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), cfg.timeoutMs ?? 30_000);
        try {
            const resp = await fetchImpl(url.toString(), {
                method: cfg.method ?? 'GET',
                headers,
                body,
                signal: controller.signal,
            });
            clearTimeout(timer);

            const raw = await resp.text();
            const maxBytes = cfg.maxResponseBytes ?? 200_000;
            if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
                return {
                    success: false,
                    error: {
                        code: 'RESPONSE_TOO_LARGE',
                        message: `api_call response exceeds ${maxBytes} bytes`,
                    },
                };
            }

            let parsed: unknown = raw;
            if (cfg.expectJson !== false && raw.length > 0) {
                try {
                    parsed = JSON.parse(raw);
                } catch {
                    parsed = raw;
                }
            }

            if (resp.status >= 400) {
                // Retry on 5xx + 429
                if ((resp.status >= 500 || resp.status === 429) && attempt <= maxRetries) {
                    if (!deps.skipBackoff) await backoff(attempt);
                    continue;
                }
                return {
                    success: false,
                    error: {
                        code: resp.status >= 500 ? 'UPSTREAM_SERVER_ERROR' : 'UPSTREAM_CLIENT_ERROR',
                        message: `api_call responded ${resp.status}`,
                        details: {
                            status: resp.status,
                            body: parsed,
                            retryable: resp.status >= 500 || resp.status === 429,
                        },
                    },
                };
            }

            return {
                success: true,
                output: {
                    status: resp.status,
                    headers: sanitizeHeaders(Object.fromEntries(resp.headers.entries())),
                    body: parsed,
                    attempts: attempt,
                },
            };
        } catch (err) {
            clearTimeout(timer);
            lastError = err;
            if (attempt > maxRetries) break;
            if (!deps.skipBackoff) await backoff(attempt);
        }
    }

    const err = lastError instanceof Error ? lastError : new Error(String(lastError));
    const code = err.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR';
    return {
        success: false,
        error: {
            code,
            message: err.message || 'api_call failed',
            details: { attempts: attempt, retryable: true },
        },
    };
}

// ---------------------------------------------------------------------------
// loop_records
// ---------------------------------------------------------------------------

interface LoopRecordsConfig {
    collection?: string;
    filter?: { match: 'all' | 'any'; rules: Array<{ field: string; op: StepConditionOperator; value?: unknown }> };
    itemsPath?: string;
    maxIterations: number;
    orderBy?: { field: string; direction: 'asc' | 'desc' };
}

export async function executeLoopRecordsStep(
    step: WorkflowStep,
    context: Record<string, unknown>,
    runtime: ToolExecutionRuntime,
    deps: StepHandlerDeps = {},
): Promise<StepResult> {
    const cfg = step.config as unknown as LoopRecordsConfig;
    if (!cfg || (!cfg.collection && !cfg.itemsPath)) {
        return invalidConfig('loop_records', 'collection or itemsPath required');
    }

    const max = cfg.maxIterations ?? 100;
    let items: unknown[];

    const resolveCid = deps.resolveCollectionId ?? resolveCollectionId;
    const listHydrated = deps.listHydratedRecords ?? listHydratedRecords;

    try {
        if (cfg.collection) {
            const collectionId = await resolveCid(runtime.tenantDb, cfg.collection);
            const rows = await listHydrated(runtime.tenantDb, collectionId, {
                limit: max,
                offset: 0,
                orderDirection: cfg.orderBy?.direction ?? 'desc',
            });
            const filtered = cfg.filter
                ? rows.filter((r) => evaluateFilter(r.values, cfg.filter!.rules, cfg.filter!.match))
                : rows;
            items = filtered.map(serializeRecord);
        } else {
            const raw = readPath(context, cfg.itemsPath!);
            if (!Array.isArray(raw)) {
                return {
                    success: false,
                    error: {
                        code: 'INVALID_LOOP_SOURCE',
                        message: `loop_records itemsPath '${cfg.itemsPath}' did not resolve to an array`,
                    },
                };
            }
            items = raw;
        }
    } catch (err) {
        return fromRecordIOError('loop_records', err);
    }

    const bounded = items.slice(0, max);
    const truncated = items.length > bounded.length;

    return {
        success: true,
        output: {
            count: bounded.length,
            truncated,
            maxIterations: max,
            items: bounded,
        },
    };
}

// ---------------------------------------------------------------------------
// create_record / update_record
// ---------------------------------------------------------------------------

interface CreateRecordConfig {
    collection: string;
    values: Record<string, unknown>;
}

interface UpdateRecordConfig {
    collection: string;
    recordId: string;
    values: Record<string, unknown>;
}

export async function executeCreateRecordStep(
    step: WorkflowStep,
    context: Record<string, unknown>,
    runtime: ToolExecutionRuntime,
    deps: StepHandlerDeps = {},
): Promise<StepResult> {
    const cfg = step.config as unknown as CreateRecordConfig;
    if (!cfg || typeof cfg.collection !== 'string' || !cfg.values || typeof cfg.values !== 'object') {
        return invalidConfig('create_record', 'collection and values are required');
    }

    const resolveCid = deps.resolveCollectionId ?? resolveCollectionId;
    const listFn = deps.listFields ?? listFields;
    const createFn = deps.createRecord ?? dmCreateRecord;

    try {
        const collectionId = await resolveCid(runtime.tenantDb, cfg.collection);
        const fields = await listFn(runtime.tenantDb, collectionId);
        const rendered = interpolateValues(cfg.values, context);
        const created = await createFn(runtime.tenantDb, collectionId, rendered, fields);
        return {
            success: true,
            output: {
                record: serializeRecord(created),
                recordId: created.id,
            },
        };
    } catch (err) {
        return fromRecordIOError('create_record', err);
    }
}

export async function executeUpdateRecordStep(
    step: WorkflowStep,
    context: Record<string, unknown>,
    runtime: ToolExecutionRuntime,
    deps: StepHandlerDeps = {},
): Promise<StepResult> {
    const cfg = step.config as unknown as UpdateRecordConfig;
    if (!cfg || typeof cfg.collection !== 'string' || typeof cfg.recordId !== 'string' || !cfg.values) {
        return invalidConfig('update_record', 'collection, recordId, and values are required');
    }

    const recordId = interpolateTemplate(cfg.recordId, context);
    if (!recordId) {
        return invalidConfig('update_record', 'recordId resolved to empty string');
    }

    const resolveCid = deps.resolveCollectionId ?? resolveCollectionId;
    const listFn = deps.listFields ?? listFields;
    const updateFn = deps.updateRecord ?? dmUpdateRecord;

    try {
        const collectionId = await resolveCid(runtime.tenantDb, cfg.collection);
        const fields = await listFn(runtime.tenantDb, collectionId);
        const rendered = interpolateValues(cfg.values, context);
        const updated = await updateFn(runtime.tenantDb, collectionId, recordId, rendered, fields);
        return {
            success: true,
            output: {
                record: serializeRecord(updated),
                recordId: updated.id,
            },
        };
    } catch (err) {
        return fromRecordIOError('update_record', err);
    }
}

// ---------------------------------------------------------------------------
// log_event
// ---------------------------------------------------------------------------

interface LogEventConfig {
    level: 'debug' | 'info' | 'warn' | 'error';
    message: string;
    data?: Record<string, unknown>;
}

export async function executeLogEventStep(
    step: WorkflowStep,
    context: Record<string, unknown>,
    runtime: ToolExecutionRuntime,
    deps: StepHandlerDeps = {},
): Promise<StepResult> {
    const cfg = step.config as unknown as LogEventConfig;
    if (!cfg || typeof cfg.message !== 'string') {
        return invalidConfig('log_event', 'message is required');
    }

    const message = interpolateTemplate(cfg.message, context);
    const data = cfg.data ? interpolateValues(cfg.data, context) : undefined;

    try {
        if (deps.writeWorkflowLog) {
            await deps.writeWorkflowLog(runtime, {
                level: cfg.level ?? 'info',
                message,
                metadata: data ?? null,
            });
        } else {
            await runtime.tenantDb.insert(tenantSchema.workflowLogs).values({
                id: randomUUID(),
                runId: runtime.workflowRunId,
                level: cfg.level ?? 'info',
                message,
                metadata: data ?? null,
            });
        }
    } catch (err) {
        // Log-persist failure must not crash the step; emit to pino and
        // return success: the in-process log and the DB log are redundant
        // telemetry, not a durable side effect.
        logger.error(
            {
                err: err instanceof Error ? err.message : String(err),
                tenantId: runtime.tenantId,
                workflowRunId: runtime.workflowRunId,
                stepKey: runtime.stepKey,
                alert: 'LOG_EVENT_WRITE_FAILED',
            },
            'log_event failed to persist workflow_logs row',
        );
    }

    return {
        success: true,
        output: {
            level: cfg.level ?? 'info',
            message,
            data: data ?? null,
        },
    };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function invalidConfig(step: string, message: string): StepResult {
    return {
        success: false,
        error: { code: 'INVALID_STEP_CONFIG', message: `${step}: ${message}` },
    };
}

function fromRecordIOError(stepName: string, err: unknown): StepResult {
    if (err instanceof RecordIOError) {
        return { success: false, error: { code: err.code, message: err.message } };
    }
    const message = err instanceof Error ? err.message : String(err);
    return {
        success: false,
        error: { code: `${stepName.toUpperCase()}_ERROR`, message },
    };
}

function serializeRecord(record: HydratedRecord): Record<string, unknown> {
    return {
        id: record.id,
        collectionId: record.collectionId,
        createdAt: record.createdAt instanceof Date ? record.createdAt.toISOString() : record.createdAt,
        updatedAt: record.updatedAt instanceof Date ? record.updatedAt.toISOString() : record.updatedAt,
        values: record.values,
    };
}

function isDisallowedHost(hostname: string): boolean {
    const lower = hostname.toLowerCase();
    if (
        lower === 'localhost'
        || lower === '127.0.0.1'
        || lower === '::1'
        || lower.endsWith('.local')
    ) {
        return true;
    }
    if (/^10\./.test(lower) || /^192\.168\./.test(lower) || /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(lower)) {
        return true;
    }
    return false;
}

const SENSITIVE_HEADERS = new Set([
    'authorization',
    'proxy-authorization',
    'set-cookie',
    'cookie',
    'x-api-key',
    'x-auth-token',
]);

function sanitizeHeaders(headers: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers)) {
        if (SENSITIVE_HEADERS.has(k.toLowerCase())) continue;
        out[k] = v;
    }
    return out;
}

async function backoff(attempt: number): Promise<void> {
    const base = Math.min(2000, 200 * 2 ** (attempt - 1));
    const jitter = Math.floor(Math.random() * 100);
    await new Promise((resolve) => setTimeout(resolve, base + jitter));
}

export const __test = { serializeRecord, isDisallowedHost, sanitizeHeaders };
