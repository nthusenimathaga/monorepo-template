import {
    pgTable,
    uuid,
    text,
    timestamp,
    boolean,
    integer,
    jsonb,
    numeric,
    uniqueIndex,
    pgEnum,
    index,
} from 'drizzle-orm/pg-core';

// --- Existing Enums ---

export const smsTemplateScopeEnum = pgEnum('sms_template_scope', ['system']);

// --- Workflow Enums ---

export const workflowStatusEnum = pgEnum('workflow_status', [
    'draft',
    'active',
    'archived',
]);

export const workflowRunStatusEnum = pgEnum('workflow_run_status', [
    'pending',
    'running',
    'completed',
    'failed',
    'cancelled',
]);

export const workflowRunTriggerEnum = pgEnum('workflow_run_trigger', [
    'manual',
    'scheduled',
    'webhook',
    'api',
]);

export const workflowStepRunStatusEnum = pgEnum('workflow_step_run_status', [
    'pending',
    'queued',
    'running',
    'completed',
    'failed',
    'skipped',
]);

// --- Existing Tables ---

export const projects = pgTable('projects', {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    description: text('description'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const emailTemplates = pgTable(
    'email_templates',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        templateKey: text('template_key').notNull(),
        locale: text('locale').notNull().default('en'),
        subject: text('subject').notNull(),
        body: text('body').notNull(),
        signature: text('signature').notNull(),
        footer: text('footer').notNull().default('Sent by {{app_name}}'),
        buttonEnabled: boolean('button_enabled').notNull().default(false),
        buttonText: text('button_text').notNull().default('View details'),
        isActive: boolean('is_active').notNull().default(true),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        templateLookupUnique: uniqueIndex('tenant_email_templates_key_locale_uidx').on(
            table.templateKey,
            table.locale,
        ),
    }),
);

export const smsTemplates = pgTable(
    'sms_templates',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        templateKey: text('template_key').notNull(),
        locale: text('locale').notNull().default('en'),
        body: text('body').notNull(),
        isActive: boolean('is_active').notNull().default(true),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        templateLookupUnique: uniqueIndex('tenant_sms_templates_key_locale_uidx').on(
            table.templateKey,
            table.locale,
        ),
    }),
);

// --- Workflow Tables (NEW) ---

export const workflows = pgTable(
    'workflows',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        name: text('name').notNull(),
        description: text('description'),
        status: workflowStatusEnum('status').notNull().default('draft'),
        createdBy: uuid('created_by'),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        nameIdx: index('workflows_name_idx').on(table.name),
    }),
);

export const workflowVersions = pgTable(
    'workflow_versions',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        workflowId: uuid('workflow_id')
            .notNull()
            .references(() => workflows.id, { onDelete: 'cascade' }),
        version: integer('version').notNull().default(1),
        dag: jsonb('dag').notNull(), // { steps: [...], edges: [...] }
        isPublished: boolean('is_published').notNull().default(false),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        workflowVersionUnique: uniqueIndex('workflow_versions_workflow_id_version_uidx').on(
            table.workflowId,
            table.version,
        ),
        workflowIdIdx: index('workflow_versions_workflow_id_idx').on(table.workflowId),
    }),
);

export const workflowRuns = pgTable(
    'workflow_runs',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        workflowId: uuid('workflow_id')
            .notNull()
            .references(() => workflows.id, { onDelete: 'cascade' }),
        versionId: uuid('version_id')
            .notNull()
            .references(() => workflowVersions.id),
        status: workflowRunStatusEnum('status').notNull().default('pending'),
        triggerType: workflowRunTriggerEnum('trigger_type').notNull().default('manual'),
        triggerPayload: jsonb('trigger_payload'),
        context: jsonb('context').notNull().default('{}'), // shared state across steps
        startedAt: timestamp('started_at', { withTimezone: true }),
        completedAt: timestamp('completed_at', { withTimezone: true }),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        workflowIdIdx: index('workflow_runs_workflow_id_idx').on(table.workflowId),
        statusIdx: index('workflow_runs_status_idx').on(table.status),
        createdAtIdx: index('workflow_runs_created_at_idx').on(table.createdAt),
    }),
);

export const workflowStepRuns = pgTable(
    'workflow_step_runs',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        runId: uuid('run_id')
            .notNull()
            .references(() => workflowRuns.id, { onDelete: 'cascade' }),
        stepKey: text('step_key').notNull(),
        stepType: text('step_type').notNull(),
        status: workflowStepRunStatusEnum('status').notNull().default('pending'),
        input: jsonb('input'),
        output: jsonb('output'),
        error: jsonb('error'),
        attempt: integer('attempt').notNull().default(1),
        maxAttempts: integer('max_attempts').notNull().default(3),
        startedAt: timestamp('started_at', { withTimezone: true }),
        completedAt: timestamp('completed_at', { withTimezone: true }),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        runStepUnique: uniqueIndex('workflow_step_runs_run_id_step_key_uidx').on(
            table.runId,
            table.stepKey,
        ),
        runIdIdx: index('workflow_step_runs_run_id_idx').on(table.runId),
        statusIdx: index('workflow_step_runs_status_idx').on(table.status),
    }),
);

export const workflowLogs = pgTable(
    'workflow_logs',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        runId: uuid('run_id')
            .notNull()
            .references(() => workflowRuns.id, { onDelete: 'cascade' }),
        stepRunId: uuid('step_run_id').references(() => workflowStepRuns.id, { onDelete: 'set null' }),
        level: text('level').notNull().default('info'),
        message: text('message').notNull(),
        metadata: jsonb('metadata'),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        runIdIdx: index('workflow_logs_run_id_idx').on(table.runId),
        stepRunIdIdx: index('workflow_logs_step_run_id_idx').on(table.stepRunId),
    }),
);

// --- Dynamic Data Model (Phase 2) ---

export const fieldTypeEnum = pgEnum('field_type', [
    'text',
    'number',
    'boolean',
    'datetime',
    'json',
]);

export const collections = pgTable(
    'collections',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        name: text('name').notNull(),
        description: text('description'),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        nameUnique: uniqueIndex('collections_name_uidx').on(table.name),
    }),
);

export const fields = pgTable(
    'fields',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        collectionId: uuid('collection_id')
            .notNull()
            .references(() => collections.id, { onDelete: 'cascade' }),
        name: text('name').notNull(),
        type: fieldTypeEnum('type').notNull(),
        required: boolean('required').notNull().default(false),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        collectionFieldNameUnique: uniqueIndex('fields_collection_id_name_uidx').on(
            table.collectionId,
            table.name,
        ),
        collectionIdIdx: index('fields_collection_id_idx').on(table.collectionId),
    }),
);

export const records = pgTable(
    'records',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        collectionId: uuid('collection_id')
            .notNull()
            .references(() => collections.id, { onDelete: 'cascade' }),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        collectionIdIdx: index('records_collection_id_idx').on(table.collectionId),
    }),
);

export const recordValues = pgTable(
    'record_values',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        recordId: uuid('record_id')
            .notNull()
            .references(() => records.id, { onDelete: 'cascade' }),
        fieldId: uuid('field_id')
            .notNull()
            .references(() => fields.id, { onDelete: 'cascade' }),
        valueText: text('value_text'),
        valueNumber: numeric('value_number'),
        valueBoolean: boolean('value_boolean'),
        valueDatetime: timestamp('value_datetime', { withTimezone: true }),
        valueJson: jsonb('value_json'),
        updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        recordFieldUnique: uniqueIndex('record_values_record_id_field_id_uidx').on(
            table.recordId,
            table.fieldId,
        ),
        recordIdIdx: index('record_values_record_id_idx').on(table.recordId),
        fieldIdIdx: index('record_values_field_id_idx').on(table.fieldId),
    }),
);

export const recordRelations = pgTable(
    'record_relations',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        fromRecordId: uuid('from_record_id')
            .notNull()
            .references(() => records.id, { onDelete: 'cascade' }),
        toRecordId: uuid('to_record_id')
            .notNull()
            .references(() => records.id, { onDelete: 'cascade' }),
        relationType: text('relation_type').notNull(),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        fromRecordIdIdx: index('record_relations_from_record_id_idx').on(table.fromRecordId),
        toRecordIdIdx: index('record_relations_to_record_id_idx').on(table.toRecordId),
        uniqueRelation: uniqueIndex('record_relations_from_to_type_uidx').on(
            table.fromRecordId,
            table.toRecordId,
            table.relationType,
        ),
    }),
);

// --- Outbox Events (Phase 3) ---

export const outboxEventStatusEnum = pgEnum('outbox_event_status', [
    'pending',
    'published',
    'failed',
]);

export const outboxEvents = pgTable(
    'outbox_events',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        // Canonical event types: 'record.created' | 'record.updated' | 'record.deleted' | 'workflow.trigger'
        eventType: text('event_type').notNull(),
        aggregateType: text('aggregate_type').notNull(),
        aggregateId: uuid('aggregate_id').notNull(),
        payloadJson: jsonb('payload_json').notNull(),
        status: outboxEventStatusEnum('status').notNull().default('pending'),
        attempts: integer('attempts').notNull().default(0),
        errorMessage: text('error_message'),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
        publishedAt: timestamp('published_at', { withTimezone: true }),
    },
    (table) => ({
        statusCreatedAtIdx: index('outbox_events_status_created_at_idx').on(
            table.status,
            table.createdAt,
        ),
        aggregateIdx: index('outbox_events_aggregate_idx').on(
            table.aggregateType,
            table.aggregateId,
        ),
    }),
);

// --- Communication Logs (Phase 4) ---

export const communicationChannelEnum = pgEnum('communication_channel', [
    'email',
    'sms',
    'whatsapp',
]);

export const communicationStatusEnum = pgEnum('communication_status', [
    'queued',
    'sent',
    'failed',
]);

/**
 * Record of every outbound send attempt performed by the worker
 * `send_message` step. One row per attempt — retries produce multiple rows
 * linked by `(workflow_run_id, step_key)`. The `idempotency_key` column
 * prevents duplicate provider calls for the same logical send and is
 * enforced by a partial unique index (only on non-null keys, since legacy
 * or ad-hoc sends may omit it).
 */
export const communicationLogs = pgTable(
    'communication_logs',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        channel: communicationChannelEnum('channel').notNull(),
        toAddress: text('to_address').notNull(),
        status: communicationStatusEnum('status').notNull().default('queued'),
        /**
         * Provider-specific discriminator within a channel. Optional for
         * email/sms (one provider each today) but required context for
         * whatsapp, which supports `cloud_api` and `infobip` side-by-side.
         */
        provider: text('provider'),
        subject: text('subject'),
        bodyPreview: text('body_preview'),
        providerMessageId: text('provider_message_id'),
        errorCode: text('error_code'),
        errorMessage: text('error_message'),
        workflowRunId: uuid('workflow_run_id').references(() => workflowRuns.id, {
            onDelete: 'set null',
        }),
        stepKey: text('step_key'),
        idempotencyKey: text('idempotency_key'),
        metadata: jsonb('metadata'),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
        sentAt: timestamp('sent_at', { withTimezone: true }),
    },
    (table) => ({
        channelStatusIdx: index('communication_logs_channel_status_idx').on(
            table.channel,
            table.status,
        ),
        workflowRunIdx: index('communication_logs_workflow_run_idx').on(
            table.workflowRunId,
            table.stepKey,
        ),
        createdAtIdx: index('communication_logs_created_at_idx').on(table.createdAt),
        idempotencyUnique: uniqueIndex('communication_logs_idempotency_key_uidx').on(
            table.idempotencyKey,
        ),
    }),
);

// --- Workflow Triggers (Phase 5) ---

export const workflowTriggerTypeEnum = pgEnum('workflow_trigger_type', [
    'cron',
    'webhook',
    'record_created',
    'record_updated',
    'whatsapp_message',
]);

/**
 * Declarative trigger binding for a workflow. One workflow may have many
 * trigger rows — each binds a specific activation source (cron, webhook,
 * record event) to that workflow.
 *
 * - `scheduleExpression` / `eventbridgeScheduleName` apply to `cron`.
 *   `eventbridgeScheduleName` is filled in after the EventBridge schedule
 *   is created and is used to drive update/delete operations.
 * - `collectionId` + `fieldFilter` apply to `record_created` / `record_updated`.
 *   `fieldFilter` is evaluated in-memory by the dispatcher.
 * - `webhookPath` is the public slug; `secretKeyRef` names the tenant secret
 *   holding the HMAC-SHA256 signing key.
 */
export const workflowTriggers = pgTable(
    'workflow_triggers',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        workflowId: uuid('workflow_id')
            .notNull()
            .references(() => workflows.id, { onDelete: 'cascade' }),
        triggerType: workflowTriggerTypeEnum('trigger_type').notNull(),
        isEnabled: boolean('is_enabled').notNull().default(true),
        scheduleExpression: text('schedule_expression'),
        eventbridgeScheduleName: text('eventbridge_schedule_name'),
        collectionId: uuid('collection_id').references(() => collections.id, {
            onDelete: 'cascade',
        }),
        fieldFilter: jsonb('field_filter'),
        webhookPath: text('webhook_path'),
        secretKeyRef: text('secret_key_ref'),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        typeEnabledIdx: index('workflow_triggers_type_enabled_idx').on(
            table.triggerType,
            table.isEnabled,
        ),
        collectionTypeIdx: index('workflow_triggers_collection_type_idx').on(
            table.collectionId,
            table.triggerType,
        ),
        workflowIdx: index('workflow_triggers_workflow_idx').on(table.workflowId),
        webhookPathUnique: uniqueIndex('workflow_triggers_webhook_path_uidx').on(
            table.webhookPath,
        ),
    }),
);

/**
 * Idempotency ledger for public webhook deliveries. The webhook receiver
 * writes a row per `(triggerId, idempotencyKey)` pair on accept; a unique
 * index short-circuits duplicate deliveries within the retention window.
 */
export const webhookDeliveries = pgTable(
    'webhook_deliveries',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        triggerId: uuid('trigger_id')
            .notNull()
            .references(() => workflowTriggers.id, { onDelete: 'cascade' }),
        idempotencyKey: text('idempotency_key').notNull(),
        outboxEventId: uuid('outbox_event_id').references(() => outboxEvents.id, {
            onDelete: 'set null',
        }),
        receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        triggerKeyUnique: uniqueIndex('webhook_deliveries_trigger_idempotency_uidx').on(
            table.triggerId,
            table.idempotencyKey,
        ),
        receivedAtIdx: index('webhook_deliveries_received_at_idx').on(table.receivedAt),
    }),
);

// --- WhatsApp Channel State (Phase 7) ---

export const whatsappProviderEnum = pgEnum('whatsapp_provider', [
    'cloud_api',
    'infobip',
]);

export const whatsappChannelStatusEnum = pgEnum('whatsapp_channel_status', [
    'pending',
    'active',
    'disabled',
    'failed',
]);

/**
 * Per-tenant WhatsApp number state. One row per (provider, phoneNumberId)
 * pair; most tenants have a single row. Populated by the Embedded Signup
 * completion endpoint (Cloud API) or the Infobip registration webhook
 * (Infobip). `status = 'disabled'` is driven by provider-side events such
 * as Meta de-authorization or quality downgrade to RED.
 */
export const whatsappChannelState = pgTable(
    'whatsapp_channel_state',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        provider: whatsappProviderEnum('provider').notNull(),
        wabaId: text('waba_id'),
        phoneNumberId: text('phone_number_id').notNull(),
        displayNumber: text('display_number'),
        verifiedName: text('verified_name'),
        qualityRating: text('quality_rating'), // 'GREEN' | 'YELLOW' | 'RED' | null
        status: whatsappChannelStatusEnum('status').notNull().default('pending'),
        lastError: text('last_error'),
        lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
        metadata: jsonb('metadata'),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        providerPhoneUnique: uniqueIndex('whatsapp_channel_state_provider_phone_uidx').on(
            table.provider,
            table.phoneNumberId,
        ),
        wabaIdx: index('whatsapp_channel_state_waba_idx').on(table.wabaId),
        statusIdx: index('whatsapp_channel_state_status_idx').on(table.status),
    }),
);

/**
 * WhatsApp webhook dedupe ledger. Replaces the Redis `wa:seen:{wamid}` TTL
 * store: unique `(provider, wamid)` means the first webhook to arrive wins,
 * any replay is rejected at the DB layer inside the same transaction as the
 * outbox insert. `kind` retains the normalised event type so operational
 * queries can distinguish inbound messages from delivery statuses without
 * reparsing the raw payload.
 */
export const whatsappInboundEvents = pgTable(
    'whatsapp_inbound_events',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        provider: whatsappProviderEnum('provider').notNull(),
        wamid: text('wamid').notNull(),
        kind: text('kind').notNull(), // 'message' | 'status' | 'phone_number_quality_update' | 'account_update'
        phoneNumberId: text('phone_number_id'),
        wabaId: text('waba_id'),
        fromAddress: text('from_address'),
        toAddress: text('to_address'),
        direction: text('direction'), // 'inbound' | 'outbound' | null
        messageType: text('message_type'),
        status: text('status'),
        payload: jsonb('payload').notNull(),
        outboxEventId: uuid('outbox_event_id').references(() => outboxEvents.id, {
            onDelete: 'set null',
        }),
        receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        providerWamidUnique: uniqueIndex('whatsapp_inbound_events_provider_wamid_uidx').on(
            table.provider,
            table.wamid,
        ),
        receivedAtIdx: index('whatsapp_inbound_events_received_at_idx').on(table.receivedAt),
        phoneNumberIdx: index('whatsapp_inbound_events_phone_idx').on(table.phoneNumberId),
    }),
);
