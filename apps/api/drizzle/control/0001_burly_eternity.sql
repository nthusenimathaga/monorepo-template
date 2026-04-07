CREATE TYPE "public"."email_template_scope" AS ENUM('system');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "email_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope" "email_template_scope" DEFAULT 'system' NOT NULL,
	"template_key" text NOT NULL,
	"locale" text DEFAULT 'en' NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"signature" text NOT NULL,
	"button_enabled" boolean DEFAULT false NOT NULL,
	"button_text" text DEFAULT 'View details' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "control_email_templates_key_locale_uidx" ON "email_templates" USING btree ("template_key","locale");
--> statement-breakpoint
INSERT INTO "email_templates" ("scope", "template_key", "locale", "subject", "body", "signature", "button_enabled", "button_text", "is_active")
VALUES (
	'system',
	'welcome_email',
	'en',
	'Welcome to {{app_name}}, {{recipient_name}}',
	'Hi {{recipient_name}},\n\nYour workspace {{tenant_name}} is ready. You can now open your dashboard and start working.',
	'Thanks,\nThe {{app_name}} team',
	true,
	'Open dashboard',
	true
)
ON CONFLICT ("template_key", "locale") DO NOTHING;