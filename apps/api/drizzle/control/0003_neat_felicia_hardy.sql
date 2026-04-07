CREATE TABLE IF NOT EXISTS "password_reset_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "password_reset_tokens_token_hash_idx" ON "password_reset_tokens" USING btree ("token_hash");
--> statement-breakpoint
INSERT INTO "email_templates" ("scope", "template_key", "locale", "subject", "body", "signature", "button_enabled", "button_text", "is_active")
VALUES (
	'system',
	'password_reset_email',
	'en',
	'Reset your {{app_name}} password',
	'Hi {{recipient_name}},\n\nWe received a request to reset your password. Use the button below to choose a new password.\n\nIf you did not request this, you can ignore this email.',
	'Thanks,\nThe {{app_name}} team',
	true,
	'Reset password',
	true
)
ON CONFLICT ("template_key", "locale") DO NOTHING;
