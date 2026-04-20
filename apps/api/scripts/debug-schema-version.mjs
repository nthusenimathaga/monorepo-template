import 'dotenv/config';
import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.CONTROL_DB_URL);
const rows = await sql`SELECT tenant_id, schema_version, encrypted_conn_string IS NOT NULL as has_conn FROM tenant_projects`;
console.log(rows);
