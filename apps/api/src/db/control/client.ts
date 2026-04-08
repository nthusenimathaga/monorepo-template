import { createControlDb, type ControlDb } from '@neon-monorepo/db';
import { env } from '../../config/env.js';

export const controlDb = createControlDb(env.neon.controlDbUrl);

export type { ControlDb };
