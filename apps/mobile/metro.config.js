const { getDefaultConfig } = require("expo/metro-config");
const { createRequire } = require("module");
const path = require("path");
const { withUniwindConfig } = require("uniwind/metro");

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// pnpm workspaces may not create expo/node_modules/@expo paths that Metro expects by default.
// Resolve the supervising worker via Expo's own module context to get a real absolute path.
const expoRequire = createRequire(require.resolve("expo/package.json"));
config.transformerPath = expoRequire.resolve(
  "@expo/metro-config/build/transform-worker/supervising-transform-worker"
);

// Fall back to Node crawler because Watchman FSEvents startup is failing on this machine.
config.resolver.useWatchman = false;

// In a monorepo, watching every app can exceed macOS file descriptor limits.
// Keep watches focused on this app plus shared packages.
const workspaceRoot = path.resolve(__dirname, "../..");
const packagesRoot = path.resolve(workspaceRoot, "packages");
const packagePrefix = `${packagesRoot}${path.sep}`;
const escapedMobileRoot = __dirname.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

config.watchFolders = (config.watchFolders || []).filter((folder) => {
  return (
    folder === __dirname ||
    folder === packagesRoot ||
    folder.startsWith(packagePrefix)
  );
});

// Avoid recursive traversal through pnpm symlinked node_modules trees.
config.resolver.unstable_enableSymlinks = false;
config.resolver.disableHierarchicalLookup = true;
config.resolver.nodeModulesPaths = [path.resolve(workspaceRoot, "node_modules")];
config.resolver.blockList = new RegExp(`^${escapedMobileRoot}\\/node_modules\\/.*`);

// Apply uniwind modifications before exporting
const uniwindConfig = withUniwindConfig(config, {
  // relative path to your global.css file
  cssEntryFile: "./src/global.css",
  // optional: path to typings
  dtsFile: "./src/uniwind-types.d.ts",
});

module.exports = uniwindConfig;
