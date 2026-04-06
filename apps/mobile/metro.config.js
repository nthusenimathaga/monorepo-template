const { getDefaultConfig } = require("expo/metro-config");
const { createRequire } = require("module");
const { withUniwindConfig } = require("uniwind/metro");

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// pnpm workspaces may not create expo/node_modules/@expo paths that Metro expects by default.
// Resolve the supervising worker via Expo's own module context to get a real absolute path.
const expoRequire = createRequire(require.resolve("expo/package.json"));
config.transformerPath = expoRequire.resolve(
  "@expo/metro-config/build/transform-worker/supervising-transform-worker"
);

// Apply uniwind modifications before exporting
const uniwindConfig = withUniwindConfig(config, {
  // relative path to your global.css file
  cssEntryFile: "./src/global.css",
  // optional: path to typings
  dtsFile: "./src/uniwind-types.d.ts",
});

module.exports = uniwindConfig;
