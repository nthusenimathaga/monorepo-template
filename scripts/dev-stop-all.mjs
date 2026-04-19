import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const pidDir = path.join(rootDir, '.dev-all');

const fallbackPatterns = [
    'pnpm dev:api',
    'pnpm dev:web',
    'pnpm dev:mobile',
    'pnpm dev:worker:provision',
    'pnpm dev:worker:migrate',
    'pnpm dev:worker:email',
    'pnpm dev:worker:sms',
    'pnpm dev:worker:execute',
    'tsx watch src/index.ts',
    'tsx src/workers/tenant-provision.worker.ts',
    'tsx src/workers/schema-migrate.worker.ts',
    'tsx src/workers/email.worker.ts',
    'tsx src/workers/sms.worker.ts',
    'vite dev --port 3000',
    'expo start',
];

function killPid(pid) {
    try {
        process.kill(pid, 'SIGTERM');
        return true;
    } catch (error) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 'ESRCH') {
            return false;
        }
        throw error;
    }
}

let killed = 0;

if (fs.existsSync(pidDir)) {
    for (const entry of fs.readdirSync(pidDir)) {
        if (!entry.endsWith('.pid')) {
            continue;
        }
        const pidFile = path.join(pidDir, entry);
        const raw = fs.readFileSync(pidFile, 'utf8').trim();
        const pid = Number(raw);
        if (Number.isInteger(pid) && pid > 0) {
            if (killPid(pid)) {
                killed += 1;
                console.log(`Stopped ${entry.replace(/\.pid$/, '')} (pid ${pid})`);
            }
        }
        fs.rmSync(pidFile, { force: true });
    }
}

for (const pattern of fallbackPatterns) {
    const lookup = spawnSync('pgrep', ['-f', pattern], { encoding: 'utf8' });
    if (lookup.status !== 0 || !lookup.stdout.trim()) {
        continue;
    }

    const pids = lookup.stdout
        .split(/\s+/)
        .map((value) => Number(value.trim()))
        .filter((value) => Number.isInteger(value) && value > 0 && value !== process.pid);

    for (const pid of pids) {
        if (killPid(pid)) {
            killed += 1;
            console.log(`Stopped process ${pid} matching ${pattern}`);
        }
    }
}

if (fs.existsSync(pidDir) && fs.readdirSync(pidDir).length === 0) {
    fs.rmSync(pidDir, { recursive: true, force: true });
}

if (killed === 0) {
    console.log('No dev processes found to stop.');
} else {
    console.log(`Stopped ${killed} dev process${killed === 1 ? '' : 'es'}.`);
}