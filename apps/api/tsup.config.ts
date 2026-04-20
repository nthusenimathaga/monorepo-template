import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'workers/tenant-provision.worker': 'src/workers/tenant-provision.worker.ts',
    'workers/schema-migrate.worker': 'src/workers/schema-migrate.worker.ts',
    'workers/email.worker': 'src/workers/email.worker.ts',
    'workers/sms.worker': 'src/workers/sms.worker.ts',
    'workers/outbox-publisher.worker': 'src/workers/outbox-publisher.worker.ts',
    'workers/trigger-dispatcher.worker': 'src/workers/trigger-dispatcher.worker.ts',
  },
  format: ['esm'],
  target: 'node18',
  sourcemap: true,
  clean: true,
  dts: false,
  splitting: false,
  loader: {
    '.html': 'text',
  },
});
