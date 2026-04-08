DO $$ BEGIN
    CREATE TYPE "public"."workflow_status" AS ENUM('draft', 'active', 'archived');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
    CREATE TYPE "public"."workflow_run_status" AS ENUM('pending', 'running', 'completed', 'failed', 'cancelled');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
    CREATE TYPE "public"."workflow_run_trigger" AS ENUM('manual', 'scheduled', 'webhook', 'api');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
    CREATE TYPE "public"."workflow_step_run_status" AS ENUM('pending', 'queued', 'running', 'completed', 'failed', 'skipped');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "workflows" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "name" text NOT NULL,
    "description" text,
    "status" "workflow_status" DEFAULT 'draft' NOT NULL,
    "created_by" uuid,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "workflow_versions" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "workflow_id" uuid NOT NULL REFERENCES "workflows"("id") ON DELETE cascade,
    "version" integer DEFAULT 1 NOT NULL,
    "dag" jsonb NOT NULL,
    "is_published" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "workflow_runs" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "workflow_id" uuid NOT NULL REFERENCES "workflows"("id") ON DELETE cascade,
    "version_id" uuid NOT NULL REFERENCES "workflow_versions"("id"),
    "status" "workflow_run_status" DEFAULT 'pending' NOT NULL,
    "trigger_type" "workflow_run_trigger" DEFAULT 'manual' NOT NULL,
    "trigger_payload" jsonb,
    "context" jsonb DEFAULT '{}' NOT NULL,
    "started_at" timestamp with time zone,
    "completed_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "workflow_step_runs" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "run_id" uuid NOT NULL REFERENCES "workflow_runs"("id") ON DELETE cascade,
    "step_key" text NOT NULL,
    "step_type" text NOT NULL,
    "status" "workflow_step_run_status" DEFAULT 'pending' NOT NULL,
    "input" jsonb,
    "output" jsonb,
    "error" jsonb,
    "attempt" integer DEFAULT 1 NOT NULL,
    "max_attempts" integer DEFAULT 3 NOT NULL,
    "started_at" timestamp with time zone,
    "completed_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "workflow_logs" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "run_id" uuid NOT NULL REFERENCES "workflow_runs"("id") ON DELETE cascade,
    "step_run_id" uuid REFERENCES "workflow_step_runs"("id") ON DELETE set null,
    "level" text DEFAULT 'info' NOT NULL,
    "message" text NOT NULL,
    "metadata" jsonb,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workflows_name_idx" ON "workflows" USING btree ("name");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "workflow_versions_workflow_id_version_uidx" ON "workflow_versions" USING btree ("workflow_id", "version");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workflow_versions_workflow_id_idx" ON "workflow_versions" USING btree ("workflow_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workflow_runs_workflow_id_idx" ON "workflow_runs" USING btree ("workflow_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workflow_runs_status_idx" ON "workflow_runs" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workflow_runs_created_at_idx" ON "workflow_runs" USING btree ("created_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "workflow_step_runs_run_id_step_key_uidx" ON "workflow_step_runs" USING btree ("run_id", "step_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workflow_step_runs_run_id_idx" ON "workflow_step_runs" USING btree ("run_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workflow_step_runs_status_idx" ON "workflow_step_runs" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workflow_logs_run_id_idx" ON "workflow_logs" USING btree ("run_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workflow_logs_step_run_id_idx" ON "workflow_logs" USING btree ("step_run_id");
