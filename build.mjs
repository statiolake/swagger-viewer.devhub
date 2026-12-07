// Builds the extension: the ui part into dist/ui.js, and Swagger UI
// (swagger-ui-dist, the version package.json pins) into page/swagger-ui/,
// beside the frame's own page/ files.
//
// The ui part runs in a Worker of DevHub's UI part runner: one bundled file,
// no Node, `@devhub/api` (and the `std` modules it provides) external.
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { build } from "esbuild";

await build({
  entryPoints: { ui: "src/ui/index.ts" },
  outdir: "dist",
  bundle: true,
  platform: "neutral",
  format: "cjs",
  target: "es2022",
  external: ["@devhub/api", "@devhub/api/*"],
  logLevel: "warning",
});

// The frame's library: served from page/ by DevHub, never fetched.
const swaggerUi = dirname(createRequire(import.meta.url).resolve("swagger-ui-dist/package.json"));
const vendor = join("page", "swagger-ui");
rmSync(vendor, { recursive: true, force: true });
mkdirSync(vendor, { recursive: true });
for (const file of ["swagger-ui-bundle.js", "swagger-ui.css", "LICENSE", "NOTICE"])
  copyFileSync(join(swaggerUi, file), join(vendor, file));
