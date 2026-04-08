/* eslint-disable @typescript-eslint/no-require-imports */
const dotenv = require('dotenv');
const { defineConfig } = require('drizzle-kit');
const path = require('node:path');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

module.exports = defineConfig({
    schema: '../../packages/db/src/tenant/schema.ts',
    out: './drizzle/tenant',
    dialect: 'postgresql',
    dbCredentials: {
        url: process.env.CONTROL_DB_URL,
    },
});
