import { defineConfig } from 'tsup';

export default defineConfig({
    entry: {
        index: 'src/index.ts',
        'control/index': 'src/control/index.ts',
        'tenant/index': 'src/tenant/index.ts',
        'control/schema': 'src/control/schema.ts',
        'tenant/schema': 'src/tenant/schema.ts',
    },
    format: ['esm'],
    target: 'node18',
    sourcemap: true,
    clean: true,
    dts: true,
    splitting: false,
});
