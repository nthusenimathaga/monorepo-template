import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import * as schema from './schema.js';

export type ControlDb = ReturnType<typeof createControlDb>;

export function createControlDb(controlDbUrl: string) {
    const sql = neon(controlDbUrl);
    return drizzle(sql, { schema });
}
