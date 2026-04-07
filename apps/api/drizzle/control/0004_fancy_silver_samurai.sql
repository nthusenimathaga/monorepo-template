ALTER TABLE "email_templates"
ADD COLUMN IF NOT EXISTS "footer" text DEFAULT 'Sent by {{app_name}}' NOT NULL;