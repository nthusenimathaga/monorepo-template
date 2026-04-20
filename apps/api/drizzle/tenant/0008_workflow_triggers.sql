-- Phase 5: workflow triggers + webhook idempotency ledger

CREATE TYPE "public"."workflow_trigger_type" AS ENUM('cron', 'webhook', 'record_created', 'record_updated');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "workflow_triggers" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "workflow_id" uuid NOT NULL REFERENCES "workflows"("id") ON DELETE CASCADE,
    "trigger_type" "workflow_trigger_type" NOT NULL,
    "is_enabled" boolean DEFAULT true NOT NULL,
    "schedule_expression" text,
    "eventbridge_schedule_name" text,
    "collection_id" uuid REFERENCES "collections"("id") ON DELETE CASCADE,
    "field_filter" jsonb,
    "webhook_path" text,
    "secret_key_ref" text,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    "updated_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workflow_triggers_type_enabled_idx"
    ON "workflow_triggers" ("trigger_type", "is_enabled");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workflow_triggers_collection_type_idx"
    ON "workflow_triggers" ("collection_id", "trigger_type");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workflow_triggers_workflow_idx"
    ON "workflow_triggers" ("workflow_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "workflow_triggers_webhook_path_uidx"
    ON "workflow_triggers" ("webhook_path");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "webhook_deliveries" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "trigger_id" uuid NOT NULL REFERENCES "workflow_triggers"("id") ON DELETE CASCADE,
    "idempotency_key" text NOT NULL,
    "outbox_event_id" uuid REFERENCES "outbox_events"("id") ON DELETE SET NULL,
    "received_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "webhook_deliveries_trigger_idempotency_uidx"
    ON "webhook_deliveries" ("trigger_id", "idempotency_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "webhook_deliveries_received_at_idx"
    ON "webhook_deliveries" ("received_at");
-- Phase 5: workflow triggers + webhook idempotency ledger

CREATE TYPE "public"."workflow_trigger_type" AS ENUM('cron', 'webhook', 'record_created', 'record_updated');

CREATE TABLE IF NOT EXISTS "workflow_triggers" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "workflow_id" uuid NOT NULL REFERENCES "workflows"("id") ON DELETE CASCADE,
    "trigger_type" "workflow_trigger_type" NOT NULL,
    "is_enabled" boolean DEFAULT true NOT NULL,
    "schedule_expression" text,
    "eventbridge_schedule_name" text,
    "collection_id" uuid REFERENCES "collections"("id") ON DELETE CASCADE,
    "field_filter" jsonb,
    "webhook_path" text,
    "secret_key_ref" text,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    "updated_at" timestamptz DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "workflow_triggers_type_enabled_idx"
    ON "workflow_triggers" ("trigger_type", "is_enabled");
CREATE INDEX IF NOT EXISTS "workflow_triggers_collection_type_idx"
    ON "workflow_triggers" ("collection_id", "trigger_type");
CREATE INDEX IF NOT EXISTS "workflow_triggers_workflow_idx"
    ON "workflow_triggers" ("workflow_id");
CREATE UNIQUE INDEX IF NOT EXISTS "workflow_triggers_webhook_path_uidx"
    ON "workflow_triggers" ("webhook_path");

CREATE TABLE IF NOT EXISTS "webhook_deliveries" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "trigger_id" uuid NOT NULL REFERENCES "workflow_triggers"("id") ON DELETE CASCADE,
    "idempotency_key" text NOT NULL,
    "outbox_event_id" uuid REFERENCES "outbox_events"("id") ON DELETE SET NULL,
    "received_at" timestamptz DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "webhook_deliveries_trigger_idempotency_uidx"
    ON "webhook_deliveries" ("trigger_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "webhook_deliveries_received_at_idx"
    ON "webhook_deliveries" ("received_at");
