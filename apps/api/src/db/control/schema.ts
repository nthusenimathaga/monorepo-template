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

// --- Tenants ---

export const tenants = pgTable('tenants', {
  id: uuid('id').defaultRandom().primaryKey(),
  externalOrgId: text('external_org_id').unique(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  status: tenantStatusEnum('status').notNull().default('provisioning'),
  region: text('region').default('aws-eu-central-1'),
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
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  userAgent: text('user_agent'),
  ipAddress: text('ip_address'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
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
