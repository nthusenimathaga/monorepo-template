import { defineConfig } from 'tsup';

export default defineConfig({
    entry: {
        index: 'src/index.ts',
        schemas: 'src/schemas.ts',
        types: 'src/types.ts',
    },
    format: ['esm'],
    target: 'node18',
    sourcemap: true,
    clean: true,
    dts: true,
    splitting: false,
});
