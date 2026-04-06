import dotenv from 'dotenv';
import { defineConfig } from 'drizzle-kit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export default defineConfig({
  schema: './src/db/control/schema.ts',
  out: './drizzle/control',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env['CONTROL_DB_URL']!,
  },
});
