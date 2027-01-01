import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "dist");
mkdirSync(outDir, { recursive: true });

const result = await build({
  entryPoints: [join(here, "src", "app.ts")],
  bundle: true,
  minify: true,
  format: "iife",
  platform: "browser",
  target: ["es2020"],
  write: false,
  logLevel: "info",
});

const bundledJs = result.outputFiles[0].text;
const template = readFileSync(join(here, "src", "template.html"), "utf8");
const html = template.replace("/*__APP_BUNDLE__*/", () => bundledJs);

const outFile = join(outDir, "viewport.html");
writeFileSync(outFile, html, "utf8");
console.log(`Built ${outFile} (${Buffer.byteLength(html, "utf8")} bytes)`);
