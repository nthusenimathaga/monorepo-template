ALTER TABLE "tenants"
    ADD COLUMN IF NOT EXISTS "ai_agent_enabled" boolean DEFAULT true NOT NULL,
    ADD COLUMN IF NOT EXISTS "ai_agent_max_runs_per_hour" integer DEFAULT 500 NOT NULL,
    ADD COLUMN IF NOT EXISTS "ai_agent_max_tool_calls_per_hour" integer DEFAULT 5000 NOT NULL;
