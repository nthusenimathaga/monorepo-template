DO $$ BEGIN
    CREATE TYPE "public"."field_type" AS ENUM('text', 'number', 'boolean', 'datetime', 'json');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "collections" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "name" text NOT NULL,
    "description" text,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "collections_name_uidx" ON "collections" ("name");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "fields" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "collection_id" uuid NOT NULL REFERENCES "collections"("id") ON DELETE cascade,
    "name" text NOT NULL,
    "type" "field_type" NOT NULL,
    "required" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "fields_collection_id_name_uidx" ON "fields" ("collection_id", "name");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "fields_collection_id_idx" ON "fields" ("collection_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "records" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "collection_id" uuid NOT NULL REFERENCES "collections"("id") ON DELETE cascade,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "records_collection_id_idx" ON "records" ("collection_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "record_values" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "record_id" uuid NOT NULL REFERENCES "records"("id") ON DELETE cascade,
    "field_id" uuid NOT NULL REFERENCES "fields"("id") ON DELETE cascade,
    "value_text" text,
    "value_number" numeric,
    "value_boolean" boolean,
    "value_datetime" timestamp with time zone,
    "value_json" jsonb,
    "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "record_values_record_id_field_id_uidx" ON "record_values" ("record_id", "field_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "record_values_record_id_idx" ON "record_values" ("record_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "record_values_field_id_idx" ON "record_values" ("field_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "record_relations" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "from_record_id" uuid NOT NULL REFERENCES "records"("id") ON DELETE cascade,
    "to_record_id" uuid NOT NULL REFERENCES "records"("id") ON DELETE cascade,
    "relation_type" text NOT NULL,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "record_relations_from_record_id_idx" ON "record_relations" ("from_record_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "record_relations_to_record_id_idx" ON "record_relations" ("to_record_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "record_relations_from_to_type_uidx" ON "record_relations" ("from_record_id", "to_record_id", "relation_type");
