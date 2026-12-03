// Bundles the collector into one ESM file (dist/collector.mjs) so its image needs no node_modules.
import { build } from "esbuild";

await build({
  entryPoints: ["src/collector/main.ts"],
  outfile: "dist/collector.mjs",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  // Native image library: installed next to the bundle in the collector image.
  external: ["sharp"],
  // Some dependencies still use require(); give the ESM bundle one.
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: "info",
});
