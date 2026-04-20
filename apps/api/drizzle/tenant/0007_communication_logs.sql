-- Phase 4: Communication logs for send_message step

CREATE TYPE "public"."communication_channel" AS ENUM ('email', 'sms', 'whatsapp');
--> statement-breakpoint
CREATE TYPE "public"."communication_status" AS ENUM ('queued', 'sent', 'failed');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "communication_logs" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "channel" "communication_channel" NOT NULL,
    "to_address" text NOT NULL,
    "status" "communication_status" DEFAULT 'queued' NOT NULL,
    "subject" text,
    "body_preview" text,
    "provider_message_id" text,
    "error_code" text,
    "error_message" text,
    "workflow_run_id" uuid REFERENCES "workflow_runs"("id") ON DELETE SET NULL,
    "step_key" text,
    "idempotency_key" text,
    "metadata" jsonb,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    "sent_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "communication_logs_channel_status_idx"
    ON "communication_logs" ("channel", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "communication_logs_workflow_run_idx"
    ON "communication_logs" ("workflow_run_id", "step_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "communication_logs_created_at_idx"
    ON "communication_logs" ("created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "communication_logs_idempotency_key_uidx"
    ON "communication_logs" ("idempotency_key");
-- Phase 4: Communication logs for send_message step

CREATE TYPE "public"."communication_channel" AS ENUM ('email', 'sms', 'whatsapp');
CREATE TYPE "public"."communication_status" AS ENUM ('queued', 'sent', 'failed');

CREATE TABLE IF NOT EXISTS "communication_logs" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "channel" "communication_channel" NOT NULL,
    "to_address" text NOT NULL,
    "status" "communication_status" DEFAULT 'queued' NOT NULL,
    "subject" text,
    "body_preview" text,
    "provider_message_id" text,
    "error_code" text,
    "error_message" text,
    "workflow_run_id" uuid REFERENCES "workflow_runs"("id") ON DELETE SET NULL,
    "step_key" text,
    "idempotency_key" text,
    "metadata" jsonb,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    "sent_at" timestamp with time zone
);

CREATE INDEX IF NOT EXISTS "communication_logs_channel_status_idx"
    ON "communication_logs" ("channel", "status");

CREATE INDEX IF NOT EXISTS "communication_logs_workflow_run_idx"
    ON "communication_logs" ("workflow_run_id", "step_key");

CREATE INDEX IF NOT EXISTS "communication_logs_created_at_idx"
    ON "communication_logs" ("created_at");

CREATE UNIQUE INDEX IF NOT EXISTS "communication_logs_idempotency_key_uidx"
    ON "communication_logs" ("idempotency_key");
