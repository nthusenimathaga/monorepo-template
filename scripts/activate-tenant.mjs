import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { neon } from '@neondatabase/serverless';

function findEnvFile() {
    let dir = process.cwd();
    const { existsSync } = await import('node:fs');
    for (let i = 0; i < 5; i++) {
        const c = path.join(dir, '.env');
        if (existsSync(c)) return c;
        dir = path.dirname(dir);
    }
    return path.join(process.cwd(), '.env');
}

const { existsSync } = await import('node:fs');
let dir = process.cwd();
let envFile = path.join(dir, '.env');
for (let i = 0; i < 5; i++) {
    const c = path.join(dir, '.env');
    if (existsSync(c)) { envFile = c; break; }
    dir = path.dirname(dir);
}
dotenv.config({ path: envFile });

const tenantId = process.argv[2];
if (!tenantId) { console.error('Usage: node activate-tenant.mjs <tenantId>'); process.exit(1); }

const sql = neon(process.env.CONTROL_DB_URL);
const r = await sql`UPDATE tenants SET status = 'active', updated_at = NOW() WHERE id = ${tenantId} RETURNING id, status`;
if (!r[0]) { console.error('Tenant not found:', tenantId); process.exit(1); }
console.log('Tenant activated:', r[0]);
