import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { neon } from '@neondatabase/serverless';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const { CONTROL_DB_URL, NEON_API_KEY } = process.env;
if (!CONTROL_DB_URL) throw new Error('Missing CONTROL_DB_URL');
if (!NEON_API_KEY) throw new Error('Missing NEON_API_KEY');

const sql = neon(CONTROL_DB_URL);
const controlHost = new URL(CONTROL_DB_URL).hostname;
const endpointHint = controlHost.split('.')[0] || '';
const endpointHintNoPooler = endpointHint.endsWith('-pooler')
    ? endpointHint.slice(0, -'-pooler'.length)
    : endpointHint;

const controlMeta = await sql`SELECT current_setting('neon.project_id', true) AS project_id`;
const controlProjectId = controlMeta[0]?.project_id || null;

console.log(`Control DB host: ${controlHost}`);

const projects = [];
let cursor = '';

for (; ;) {
    const listUrl = new URL('https://console.neon.tech/api/v2/projects');
    listUrl.searchParams.set('limit', '100');
    if (cursor) {
        listUrl.searchParams.set('cursor', cursor);
    }

    const listRes = await fetch(listUrl, {
        headers: { Authorization: `Bearer ${NEON_API_KEY}`, 'Content-Type': 'application/json' },
    });

    if (!listRes.ok) {
        throw new Error(`Failed to list Neon projects: ${listRes.status} ${await listRes.text()}`);
    }

    const listJson = await listRes.json();
    const pageProjects = Array.isArray(listJson.projects) ? listJson.projects : [];
    projects.push(...pageProjects);

    const nextCursor = typeof listJson?.pagination?.cursor === 'string' ? listJson.pagination.cursor : '';
    if (!nextCursor || nextCursor === cursor || pageProjects.length === 0) {
        break;
    }

    cursor = nextCursor;
}

console.log(`Total Neon projects found: ${projects.length}`);

const protectedProjectIds = new Set();
if (controlProjectId) {
    protectedProjectIds.add(controlProjectId);
}

for (const project of projects) {
    if (!project?.id) {
        continue;
    }

    const summaryBlob = JSON.stringify(project).toLowerCase();
    if (
        summaryBlob.includes(controlHost.toLowerCase()) ||
        (endpointHint && summaryBlob.includes(endpointHint.toLowerCase())) ||
        (endpointHintNoPooler && summaryBlob.includes(endpointHintNoPooler.toLowerCase()))
    ) {
        protectedProjectIds.add(project.id);
        continue;
    }

    try {
        const detailRes = await fetch(`https://console.neon.tech/api/v2/projects/${project.id}`, {
            headers: { Authorization: `Bearer ${NEON_API_KEY}`, 'Content-Type': 'application/json' },
        });

        if (!detailRes.ok) {
            console.warn(`Could not inspect project ${project.id}: ${detailRes.status}`);
            continue;
        }

        const detailJson = await detailRes.json();
        const detailBlob = JSON.stringify(detailJson).toLowerCase();
        if (
            detailBlob.includes(controlHost.toLowerCase()) ||
            (endpointHint && detailBlob.includes(endpointHint.toLowerCase())) ||
            (endpointHintNoPooler && detailBlob.includes(endpointHintNoPooler.toLowerCase()))
        ) {
            protectedProjectIds.add(project.id);
        }
    } catch (err) {
        console.warn(`Could not inspect project ${project.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
}

if (protectedProjectIds.size === 0) {
    throw new Error('Could not detect the control Neon project automatically. Aborting deletion for safety.');
}

console.log(`Protected control project IDs: ${Array.from(protectedProjectIds).join(', ')}`);

let deletedCount = 0;
let failedCount = 0;

for (const project of projects) {
    if (!project?.id || protectedProjectIds.has(project.id)) {
        continue;
    }

    try {
        const delRes = await fetch(`https://console.neon.tech/api/v2/projects/${project.id}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${NEON_API_KEY}`, 'Content-Type': 'application/json' },
        });

        if (delRes.ok || delRes.status === 404) {
            deletedCount += 1;
            console.log(`Deleted Neon project ${project.id} (${project.name || 'unnamed'})`);
        } else {
            failedCount += 1;
            console.warn(`Failed to delete ${project.id}: ${delRes.status} ${await delRes.text()}`);
        }
    } catch (err) {
        failedCount += 1;
        console.warn(`Failed to delete ${project.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
}

console.log(`Neon project cleanup complete. Deleted: ${deletedCount}, failed: ${failedCount}`);

await sql`TRUNCATE TABLE
  sessions,
  password_reset_tokens,
  tenant_secrets,
  tenant_events,
  tenant_projects,
  user_tenants,
  users,
  tenants
  CASCADE`;

console.log('Control DB cleanup complete: cleared tenants, users, memberships, tenant projects/events/secrets, sessions, and password reset tokens.');
