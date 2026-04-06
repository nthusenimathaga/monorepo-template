import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'workers/tenant-provision.worker': 'src/workers/tenant-provision.worker.ts',
    'workers/schema-migrate.worker': 'src/workers/schema-migrate.worker.ts',
  },
  format: ['esm'],
  target: 'node18',
  sourcemap: true,
  clean: true,
  dts: false,
  splitting: false,
});
