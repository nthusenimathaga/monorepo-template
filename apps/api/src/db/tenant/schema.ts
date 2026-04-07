import { pgTable, uuid, text, timestamp, boolean, uniqueIndex, pgEnum } from 'drizzle-orm/pg-core';

export const smsTemplatesEnum = pgEnum('sms_template_scope', ['system']);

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
