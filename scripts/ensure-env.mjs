import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const rootDir = process.cwd();
const envPath = path.join(rootDir, '.env');
const envExamplePath = path.join(rootDir, '.env.example');

function readEnvFile(filePath) {
    if (!fs.existsSync(filePath)) {
        return [];
    }
    return fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
}

function toMap(lines) {
    const map = new Map();
    for (const line of lines) {
        if (!line || line.startsWith('#') || !line.includes('=')) {
            continue;
        }
        const idx = line.indexOf('=');
        const key = line.slice(0, idx).trim();
        const value = line.slice(idx + 1).trim();
        map.set(key, value);
    }
    return map;
}

function upsert(lines, key, value) {
    const index = lines.findIndex((line) => line.startsWith(`${key}=`));
    if (index === -1) {
        lines.push(`${key}=${value}`);
    } else {
        lines[index] = `${key}=${value}`;
    }
}

if (!fs.existsSync(envPath)) {
    if (!fs.existsSync(envExamplePath)) {
        console.error('Missing .env and .env.example. Cannot bootstrap environment file.');
        process.exit(1);
    }

    fs.copyFileSync(envExamplePath, envPath);
    console.log('Created .env from .env.example');
}

const lines = readEnvFile(envPath);
const values = toMap(lines);

if (!values.get('TENANT_CONN_ENCRYPTION_KEY')) {
    upsert(lines, 'TENANT_CONN_ENCRYPTION_KEY', crypto.randomBytes(32).toString('hex'));
    console.log('Generated TENANT_CONN_ENCRYPTION_KEY');
}

if (!values.get('JWT_ACCESS_SECRET')) {
    upsert(lines, 'JWT_ACCESS_SECRET', crypto.randomBytes(32).toString('hex'));
    console.log('Generated JWT_ACCESS_SECRET');
}

fs.writeFileSync(envPath, `${lines.join('\n').replace(/\n*$/, '\n')}`);

const finalValues = toMap(readEnvFile(envPath));
const required = ['NEON_API_KEY', 'CONTROL_DB_URL'];
const missing = required.filter((key) => !finalValues.get(key));

if (missing.length > 0) {
    console.error('\nMissing required environment values:');
    for (const key of missing) {
        console.error(`- ${key}`);
    }
    console.error('\nUpdate .env and run pnpm dev:all again.');
    process.exit(1);
}

console.log('Environment preflight passed.');
