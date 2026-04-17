CREATE TABLE IF NOT EXISTS "tenant_secrets" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "tenant_id" uuid NOT NULL,
    "key" text NOT NULL,
    "encrypted_value" text NOT NULL,
    "value_iv" text NOT NULL,
    "value_tag" text NOT NULL,
    "description" text,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    "updated_at" timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT "tenant_secrets_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tenant_secrets_tenant_key_uidx" ON "tenant_secrets" ("tenant_id", "key");
