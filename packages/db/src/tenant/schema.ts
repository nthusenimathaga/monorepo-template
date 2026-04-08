import {
    pgTable,
    uuid,
    text,
    timestamp,
    boolean,
    integer,
    jsonb,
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
