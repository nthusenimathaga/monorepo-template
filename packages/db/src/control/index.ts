import { Pool, neonConfig } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import ws from 'ws';
import * as schema from './schema.js';

// In Node.js the serverless driver requires a WebSocket implementation.
if (typeof globalThis.WebSocket === 'undefined') {
    neonConfig.webSocketConstructor = ws;
}

export type ControlDb = ReturnType<typeof createControlDb>;

export function createControlDb(controlDbUrl: string) {
    const pool = new Pool({ connectionString: controlDbUrl });
    return drizzle(pool, { schema });
}
