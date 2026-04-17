import {
    pgTable,
    uuid,
    text,
    timestamp,
    integer,
    boolean,
    pgEnum,
    uniqueIndex,
} from 'drizzle-orm/pg-core';

// --- Enums ---

export const tenantStatusEnum = pgEnum('tenant_status', [
    'provisioning',
    'active',
    'suspended',
    'deleting',
    'deleted',
    'migration_pending',
]);

export const userTenantRoleEnum = pgEnum('user_tenant_role', [
    'owner',
    'admin',
    'member',
]);

export const emailTemplateScopeEnum = pgEnum('email_template_scope', ['system']);

export const smsTemplateScopeEnum = pgEnum('sms_template_scope', ['system']);

// --- Tenants ---

export const tenants = pgTable('tenants', {
    id: uuid('id').defaultRandom().primaryKey(),
    externalOrgId: text('external_org_id').unique(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    status: tenantStatusEnum('status').notNull().default('provisioning'),
    region: text('region').default('aws-eu-central-1'),
    aiAgentEnabled: boolean('ai_agent_enabled').notNull().default(true),
    aiAgentMaxRunsPerHour: integer('ai_agent_max_runs_per_hour').notNull().default(500),
    aiAgentMaxToolCallsPerHour: integer('ai_agent_max_tool_calls_per_hour').notNull().default(5000),
    aiAgentMaxOutboundCallsPerHour: integer('ai_agent_max_outbound_calls_per_hour').notNull().default(1000),
    aiAgentMaxConcurrentSteps: integer('ai_agent_max_concurrent_steps').notNull().default(20),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// --- Tenant Projects ---

export const tenantProjects = pgTable('tenant_projects', {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
        .notNull()
        .references(() => tenants.id)
        .unique(),
    neonProjectId: text('neon_project_id').unique(),
    encryptedConnString: text('encrypted_conn_string'),
    connStringIv: text('conn_string_iv'),
    connStringTag: text('conn_string_tag'),
    schemaVersion: integer('schema_version').default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// --- Tenant Secrets (API credentials / auth keys used by workflow tools) ---

export const tenantSecrets = pgTable(
    'tenant_secrets',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        tenantId: uuid('tenant_id')
            .notNull()
            .references(() => tenants.id, { onDelete: 'cascade' }),
        key: text('key').notNull(),
        encryptedValue: text('encrypted_value').notNull(),
        valueIv: text('value_iv').notNull(),
        valueTag: text('value_tag').notNull(),
        description: text('description'),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        tenantSecretKeyUnique: uniqueIndex('tenant_secrets_tenant_key_uidx').on(
            table.tenantId,
            table.key,
        ),
    }),
);

// --- Tenant Events ---

export const tenantEvents = pgTable('tenant_events', {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
        .notNull()
        .references(() => tenants.id),
    event: text('event').notNull(),
    metadata: text('metadata'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// --- Users (Auth) ---

export const users = pgTable('users', {
    id: uuid('id').defaultRandom().primaryKey(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    name: text('name'),
    lastActiveTenantId: uuid('last_active_tenant_id').references(() => tenants.id),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// --- Sessions (Auth) ---

export const sessions = pgTable('sessions', {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
        .notNull()
        .references(() => users.id, { onDelete: 'cascade' }),
    refreshTokenHash: text('refresh_token_hash').notNull().unique(),
    familyId: uuid('family_id').notNull().defaultRandom(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    userAgent: text('user_agent'),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    familyRevokedAt: timestamp('family_revoked_at', { withTimezone: true }),
});

// --- Password Reset Tokens ---

export const passwordResetTokens = pgTable('password_reset_tokens', {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
        .notNull()
        .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// --- User-Tenant Membership (role lives here, not on user) ---

export const userTenants = pgTable(
    'user_tenants',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        userId: uuid('user_id')
            .notNull()
            .references(() => users.id, { onDelete: 'cascade' }),
        tenantId: uuid('tenant_id')
            .notNull()
            .references(() => tenants.id, { onDelete: 'cascade' }),
        role: userTenantRoleEnum('role').notNull().default('member'),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        userTenantUnique: uniqueIndex('user_tenant_unique_idx').on(table.userId, table.tenantId),
    }),
);

// --- System Email Templates ---

export const emailTemplates = pgTable(
    'email_templates',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        scope: emailTemplateScopeEnum('scope').notNull().default('system'),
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
        templateLookupUnique: uniqueIndex('control_email_templates_key_locale_uidx').on(
            table.templateKey,
            table.locale,
        ),
    }),
);

// --- System SMS Templates ---

export const smsTemplates = pgTable(
    'sms_templates',
    {
        id: uuid('id').defaultRandom().primaryKey(),
        scope: smsTemplateScopeEnum('scope').notNull().default('system'),
        templateKey: text('template_key').notNull(),
        locale: text('locale').notNull().default('en'),
        body: text('body').notNull(),
        isActive: boolean('is_active').notNull().default(true),
        createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
        updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    },
    (table) => ({
        templateLookupUnique: uniqueIndex('control_sms_templates_key_locale_uidx').on(
            table.templateKey,
            table.locale,
        ),
    }),
);
