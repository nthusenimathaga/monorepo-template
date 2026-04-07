CREATE TYPE "public"."sms_template_scope" AS ENUM('system');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "sms_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope" "sms_template_scope" DEFAULT 'system' NOT NULL,
	"template_key" text NOT NULL,
	"locale" text DEFAULT 'en' NOT NULL,
	"body" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "control_sms_templates_key_locale_uidx" ON "sms_templates" USING btree ("template_key","locale");
--> statement-breakpoint
INSERT INTO "sms_templates" ("scope", "template_key", "locale", "body", "is_active")
VALUES (
	'system',
	'welcome_sms',
	'en',
	'Welcome to {{app_name}}, {{recipient_name}}! Your workspace {{tenant_name}} is ready. Get started now.',
	true
)
ON CONFLICT ("template_key", "locale") DO NOTHING;