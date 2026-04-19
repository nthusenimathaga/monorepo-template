import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const pidDir = path.join(rootDir, '.dev-all');

const [, , serviceName, command] = process.argv;

if (!serviceName || !command) {
    console.error('Usage: node scripts/dev-service.mjs <service-name> <command>');
    process.exit(1);
}

fs.mkdirSync(pidDir, { recursive: true });
const pidFile = path.join(pidDir, `${serviceName}.pid`);
fs.writeFileSync(pidFile, `${process.pid}\n`);

const child = spawn(command, {
    cwd: rootDir,
    stdio: 'inherit',
    shell: true,
});

const cleanup = () => {
    try {
        if (fs.existsSync(pidFile)) {
            const recordedPid = fs.readFileSync(pidFile, 'utf8').trim();
            if (recordedPid === String(process.pid)) {
                fs.rmSync(pidFile, { force: true });
            }
        }
    } catch {
        // Best effort only.
    }
};

const forwardSignal = (signal) => {
    if (!child.killed) {
        child.kill(signal);
    }
};

process.on('SIGINT', () => forwardSignal('SIGINT'));
process.on('SIGTERM', () => forwardSignal('SIGTERM'));

child.on('exit', (code, signal) => {
    cleanup();
    if (signal) {
        process.kill(process.pid, signal);
        return;
    }
    process.exit(code ?? 0);
});

child.on('error', (error) => {
    cleanup();
    console.error(error);
    process.exit(1);
});