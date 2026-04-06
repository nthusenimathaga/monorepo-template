import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { env } from '../../config/env.js';
import * as schema from './schema.js';

const sql = neon(env.neon.controlDbUrl);

export const controlDb = drizzle(sql, { schema });

export type ControlDb = typeof controlDb;
