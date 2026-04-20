-- Phase 7: WhatsApp channel state + inbound event dedupe + communication log provider column

-- Extend existing enums.
ALTER TYPE "public"."workflow_trigger_type" ADD VALUE IF NOT EXISTS 'whatsapp_message';
--> statement-breakpoint
-- Provider column on communication_logs. Nullable — backfilled is not
-- required since pre-Phase-7 rows have a single implicit provider per
-- channel (Resend/BulkSMS).
ALTER TABLE "communication_logs" ADD COLUMN IF NOT EXISTS "provider" text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "communication_logs_channel_provider_idx"
    ON "communication_logs" ("channel", "provider");
--> statement-breakpoint
-- WhatsApp provider + status enums.
DO $$ BEGIN
    CREATE TYPE "public"."whatsapp_provider" AS ENUM('cloud_api', 'infobip');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
    CREATE TYPE "public"."whatsapp_channel_status" AS ENUM('pending', 'active', 'disabled', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "whatsapp_channel_state" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "provider" "whatsapp_provider" NOT NULL,
    "waba_id" text,
    "phone_number_id" text NOT NULL,
    "display_number" text,
    "verified_name" text,
    "quality_rating" text,
    "status" "whatsapp_channel_status" DEFAULT 'pending' NOT NULL,
    "last_error" text,
    "last_sync_at" timestamptz,
    "metadata" jsonb,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    "updated_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "whatsapp_channel_state_provider_phone_uidx"
    ON "whatsapp_channel_state" ("provider", "phone_number_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "whatsapp_channel_state_waba_idx"
    ON "whatsapp_channel_state" ("waba_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "whatsapp_channel_state_status_idx"
    ON "whatsapp_channel_state" ("status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "whatsapp_inbound_events" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "provider" "whatsapp_provider" NOT NULL,
    "wamid" text NOT NULL,
    "kind" text NOT NULL,
    "phone_number_id" text,
    "waba_id" text,
    "from_address" text,
    "to_address" text,
    "direction" text,
    "message_type" text,
    "status" text,
    "payload" jsonb NOT NULL,
    "outbox_event_id" uuid REFERENCES "outbox_events"("id") ON DELETE SET NULL,
    "received_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "whatsapp_inbound_events_provider_wamid_uidx"
    ON "whatsapp_inbound_events" ("provider", "wamid");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "whatsapp_inbound_events_received_at_idx"
    ON "whatsapp_inbound_events" ("received_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "whatsapp_inbound_events_phone_idx"
    ON "whatsapp_inbound_events" ("phone_number_id");
-- Phase 7: WhatsApp channel state + inbound event dedupe + communication log provider column

-- Extend existing enums.
ALTER TYPE "public"."workflow_trigger_type" ADD VALUE IF NOT EXISTS 'whatsapp_message';

-- Provider column on communication_logs. Nullable — backfilled is not
-- required since pre-Phase-7 rows have a single implicit provider per
-- channel (Resend/BulkSMS).
ALTER TABLE "communication_logs" ADD COLUMN IF NOT EXISTS "provider" text;

CREATE INDEX IF NOT EXISTS "communication_logs_channel_provider_idx"
    ON "communication_logs" ("channel", "provider");

-- WhatsApp provider + status enums.
DO $$ BEGIN
    CREATE TYPE "public"."whatsapp_provider" AS ENUM('cloud_api', 'infobip');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE "public"."whatsapp_channel_status" AS ENUM('pending', 'active', 'disabled', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "whatsapp_channel_state" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "provider" "whatsapp_provider" NOT NULL,
    "waba_id" text,
    "phone_number_id" text NOT NULL,
    "display_number" text,
    "verified_name" text,
    "quality_rating" text,
    "status" "whatsapp_channel_status" DEFAULT 'pending' NOT NULL,
    "last_error" text,
    "last_sync_at" timestamptz,
    "metadata" jsonb,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    "updated_at" timestamptz DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "whatsapp_channel_state_provider_phone_uidx"
    ON "whatsapp_channel_state" ("provider", "phone_number_id");
CREATE INDEX IF NOT EXISTS "whatsapp_channel_state_waba_idx"
    ON "whatsapp_channel_state" ("waba_id");
CREATE INDEX IF NOT EXISTS "whatsapp_channel_state_status_idx"
    ON "whatsapp_channel_state" ("status");

CREATE TABLE IF NOT EXISTS "whatsapp_inbound_events" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "provider" "whatsapp_provider" NOT NULL,
    "wamid" text NOT NULL,
    "kind" text NOT NULL,
    "phone_number_id" text,
    "waba_id" text,
    "from_address" text,
    "to_address" text,
    "direction" text,
    "message_type" text,
    "status" text,
    "payload" jsonb NOT NULL,
    "outbox_event_id" uuid REFERENCES "outbox_events"("id") ON DELETE SET NULL,
    "received_at" timestamptz DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "whatsapp_inbound_events_provider_wamid_uidx"
    ON "whatsapp_inbound_events" ("provider", "wamid");
CREATE INDEX IF NOT EXISTS "whatsapp_inbound_events_received_at_idx"
    ON "whatsapp_inbound_events" ("received_at");
CREATE INDEX IF NOT EXISTS "whatsapp_inbound_events_phone_idx"
    ON "whatsapp_inbound_events" ("phone_number_id");
