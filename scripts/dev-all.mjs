import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const pidDir = path.join(rootDir, '.dev-all');
const dryRun = process.argv.includes('--dry-run');
const isIntegratedEditorTerminal =
    process.env['TERM_PROGRAM'] === 'vscode' ||
    Boolean(process.env['VSCODE_PID']);

const services = [
    { name: 'api', command: 'pnpm dev:api' },
    { name: 'worker-provision', command: 'pnpm dev:worker:provision' },
    { name: 'worker-migrate', command: 'pnpm dev:worker:migrate' },
    { name: 'worker-email', command: 'pnpm dev:worker:email' },
    { name: 'worker-sms', command: 'pnpm dev:worker:sms' },
    { name: 'worker-execute', command: 'pnpm dev:worker:execute' },
    { name: 'worker-outbox', command: 'pnpm dev:worker:outbox' },
    { name: 'worker-trigger-dispatcher', command: 'pnpm dev:worker:trigger-dispatcher' },
    { name: 'web', command: 'pnpm dev:web' },
    { name: 'mobile', command: 'pnpm dev:mobile' },
];

function shellQuote(value) {
    return `'${value.replace(/'/g, `'\\''`)}'`;
}

function buildWrappedCommand(service) {
    const pidFile = path.join(pidDir, `${service.name}.pid`);
    return `mkdir -p ${shellQuote(pidDir)} && echo $$ > ${shellQuote(pidFile)} && exec ${service.command}`;
}

function buildTerminalCommand(service) {
    return [
        `cd ${shellQuote(rootDir)}`,
        `printf '\\033]1;${service.name}\\007'`,
        buildWrappedCommand(service),
    ].join(' && ');
}

function run(command, args) {
    const result = spawnSync(command, args, { stdio: 'inherit' });
    if (result.status !== 0) {
        process.exit(result.status ?? 1);
    }
}

fs.mkdirSync(pidDir, { recursive: true });

if (dryRun) {
    for (const service of services) {
        console.log(`${service.name}: ${buildTerminalCommand(service)}`);
    }
    process.exit(0);
}

if (isIntegratedEditorTerminal) {
    console.log('Detected VS Code/Cursor integrated terminal.');
    console.log('Shell scripts cannot reliably fan out into multiple integrated terminals.');
    console.log('Use the VS Code task "dev:all" for one integrated terminal per service.');
    console.log('Falling back to single-terminal mode for this pnpm command.');
    run('pnpm', ['dev:all:single']);
}

if (process.platform === 'darwin') {
    const hasAppleScript = spawnSync('which', ['osascript'], { stdio: 'ignore' }).status === 0;

    if (hasAppleScript) {
        for (const service of services) {
            const script = `tell application "Terminal"
activate
do script ${JSON.stringify(buildTerminalCommand(service))}
end tell`;
            run('osascript', ['-e', script]);
        }

        console.log('Opened dev services in separate Terminal windows.');
        console.log('Use pnpm dev:all:single if you want one multiplexed terminal instead.');
        process.exit(0);
    }
}

console.log('Falling back to single-terminal mode.');
run('pnpm', ['dev:all:single']);