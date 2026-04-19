/**
 * reset-and-seed.mjs
 *
 * 1. Deletes every Neon project linked to a tenant_projects row.
 * 2. Truncates all control-DB tables (FK-safe order).
 * 3. Creates one tenant + owner user and marks the tenant active.
 *
 * Usage:
 *   node scripts/reset-and-seed.mjs
 */

import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { neon } from '@neondatabase/serverless';
import bcrypt from 'bcrypt';

// ---------------------------------------------------------------------------
// Load .env from monorepo root
// ---------------------------------------------------------------------------
const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Walk up from the script location to find .env (works from scripts/ or apps/api/)
let envFile = null;
for (let dir = __dirname, i = 0; i < 5; i++, dir = path.dirname(dir)) {
    const candidate = path.join(dir, '.env');
    if (existsSync(candidate)) { envFile = candidate; break; }
}
if (!envFile) {
    console.error('Could not find .env file (searched up from', __dirname + ')');
    process.exit(1);
}
dotenv.config({ path: envFile });

const { CONTROL_DB_URL, NEON_API_KEY } = process.env;
if (!CONTROL_DB_URL) { console.error('CONTROL_DB_URL is not set'); process.exit(1); }
if (!NEON_API_KEY) { console.error('NEON_API_KEY is not set'); process.exit(1); }

const sql = neon(CONTROL_DB_URL);

// ---------------------------------------------------------------------------
// 1. Collect all Neon project IDs that need to be deleted
// ---------------------------------------------------------------------------
console.log('\n▶ Fetching existing tenant projects from control DB…');
const projects = await sql`SELECT neon_project_id FROM tenant_projects WHERE neon_project_id IS NOT NULL`;
console.log(`  Found ${projects.length} Neon project(s) to delete.`);

// ---------------------------------------------------------------------------
// 2. Delete each Neon project via the management API
// ---------------------------------------------------------------------------
for (const row of projects) {
    const projectId = row.neon_project_id;
    try {
        const res = await fetch(`https://console.neon.tech/api/v2/projects/${projectId}`, {
            method: 'DELETE',
            headers: {
                Authorization: `Bearer ${NEON_API_KEY}`,
                'Content-Type': 'application/json',
            },
        });
        if (res.ok || res.status === 404) {
            console.log(`  ✓ Deleted Neon project ${projectId}`);
        } else {
            const body = await res.text();
            console.warn(`  ⚠ Could not delete Neon project ${projectId}: ${res.status} ${body}`);
        }
    } catch (err) {
        console.warn(`  ⚠ Network error deleting ${projectId}:`, err.message);
    }
}

// ---------------------------------------------------------------------------
// 3. Truncate all control-DB tables in FK-safe order
// ---------------------------------------------------------------------------
console.log('\n▶ Truncating control DB tables…');
await sql`TRUNCATE TABLE
  sessions,
  password_reset_tokens,
  tenant_secrets,
  tenant_events,
  tenant_projects,
  user_tenants,
  users,
  tenants
  CASCADE`;
console.log('  ✓ All tables cleared.');

// ---------------------------------------------------------------------------
// 4. Seed: one tenant + owner user
// ---------------------------------------------------------------------------
const SEED_EMAIL = 'admin@test.com';
const SEED_PASSWORD = 'Password123!';
const SEED_NAME = 'Test Admin';
const TENANT_NAME = 'Test Organisation';
const TENANT_SLUG = 'test-org';

console.log('\n▶ Seeding tenant and user…');

const passwordHash = await bcrypt.hash(SEED_PASSWORD, 12);

const [tenant] = await sql`
  INSERT INTO tenants (name, slug, status, region)
  VALUES (${TENANT_NAME}, ${TENANT_SLUG}, 'active', 'aws-eu-central-1')
  RETURNING id, name, slug, status
`;

const [user] = await sql`
  INSERT INTO users (email, password_hash, name, last_active_tenant_id, is_active)
  VALUES (${SEED_EMAIL}, ${passwordHash}, ${SEED_NAME}, ${tenant.id}, true)
  RETURNING id, email, name
`;

await sql`
  INSERT INTO user_tenants (user_id, tenant_id, role)
  VALUES (${user.id}, ${tenant.id}, 'owner')
`;

// ---------------------------------------------------------------------------
// 5. Summary
// ---------------------------------------------------------------------------
console.log('\n✅ Seed complete!\n');
console.log('  Tenant');
console.log(`    ID     : ${tenant.id}`);
console.log(`    Name   : ${tenant.name}`);
console.log(`    Slug   : ${tenant.slug}`);
console.log(`    Status : ${tenant.status}`);
console.log('\n  Login credentials');
console.log(`    Email    : ${SEED_EMAIL}`);
console.log(`    Password : ${SEED_PASSWORD}`);
console.log('\n  User ID :', user.id);
console.log();
