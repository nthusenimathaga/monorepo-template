/* eslint-disable @typescript-eslint/no-require-imports */
const dotenv = require('dotenv');
const { defineConfig } = require('drizzle-kit');
const path = require('node:path');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

module.exports = defineConfig({
    schema: './src/db/control/schema.ts',
    out: './drizzle/control',
    dialect: 'postgresql',
    dbCredentials: {
        url: process.env.CONTROL_DB_URL,
    },
});
