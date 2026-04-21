#!/usr/bin/env node
/**
 * Generates `src/routeTree.gen.ts` non-interactively.
 *
 * Drives `@tanstack/router-generator` with the same resolved config the
 * Vite plugin uses at build time. This exists so CI can regenerate routes
 * outside of a full `vite build` and diff the result against what's
 * committed — catching drift whenever a developer adds/moves/removes a
 * route file without committing the regenerated tree.
 */

import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { Generator, getConfig } from '@tanstack/router-generator';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const webRoot = resolve(__dirname, '..');

const config = getConfig({}, webRoot);
const generator = new Generator({ config, root: webRoot });
await generator.run();
console.log('Routes generated at', config.generatedRouteTree ?? 'src/routeTree.gen.ts');
