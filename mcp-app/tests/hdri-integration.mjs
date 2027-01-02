import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const binary = process.env.BLOOD_BLENDER_BIN;
if (!binary) throw new Error("Set BLOOD_BLENDER_BIN to a built blood-blender binary");
const appDir = dirname(dirname(fileURLToPath(import.meta.url)));
const temporary = mkdtempSync(join(tmpdir(), "blood-blender-hdri-mcp-"));
const roots = [join(temporary, "a"), join(temporary, "b")];
for (const root of roots) mkdirSync(root, { recursive: true });

function rgbe(r, g, b) {
  const peak = Math.max(r, g, b);
  if (peak <= 0) return [0, 0, 0, 0];
  const [mantissa, exponent] = (() => {
    const e = Math.floor(Math.log2(peak)) + 1;
    return [peak / 2 ** e, e];
  })();
  const scale = mantissa * 256 / peak;
  return [Math.min(255, Math.floor(r * scale)), Math.min(255, Math.floor(g * scale)), Math.min(255, Math.floor(b * scale)), exponent + 128];
}

function fixture() {
  const width = 16;
  const height = 8;
  const header = Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`, "ascii");
  const pixels = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = (y + 0.5) / height;
      const u = (x + 0.5) / width;
      const sun = Math.exp(-(((u - 0.68) / 0.09) ** 2 + ((v - 0.32) / 0.12) ** 2));
      const sky = 1 - v;
      pixels.push(...rgbe(0.18 + sky * 0.35 + sun * 8, 0.22 + sky * 0.55 + sun * 6, 0.3 + sky * 0.9 + sun * 3));
    }
  }
  return Buffer.concat([header, Buffer.from(pixels)]);
}

function makeClient(name, root) {
  const client = new Client({ name, version: "1.0.0" }, { capabilities: {} });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["server.mjs"],
    cwd: appDir,
    env: { ...process.env, BLOOD_BLENDER_BIN: binary, BLOOD_BLENDER_DIR: root },
    stderr: "pipe",
  });
  transport.stderr?.on("data", (chunk) => process.stderr.write(chunk));
  return { client, transport };
}

async function raw(active, name, args, dir) {
  const result = await active.client.callTool({ name, arguments: { dir, ...args } });
  return { result, envelope: JSON.parse(result.content[0].text) };
}

async function call(active, name, args, dir) {
  const { result, envelope } = await raw(active, name, args, dir);
  assert.equal(result.isError, false, `${name}: ${result.content[0].text}`);
  assert.equal(envelope.ok, true, `${name}: ${result.content[0].text}`);
  return envelope;
}

async function workflow(active, dir) {
  writeFileSync(join(dir, "env.hdr"), fixture());
  await call(active, "scene_create", {
    materials: [{ name: "surface", base_color: "#b86b3d", metallic: 0.35, roughness: 0.3 }],
    objects: [{ name: "sphere", kind: "sphere", segments: 20, rings: 10, material: "surface" }],
    settings: { legacy_lighting: true, tone_map: "aces" },
  }, dir);
  await call(active, "scene_wave", {
    feature: "hdri",
    action: "set",
    name: "main",
    data: { image: "env.hdr", intensity: 1.4, rotation: 30 },
  }, dir);
  await call(active, "scene_render", { out: "render.png", width: 64, height: 64, ssaa: 1, shadows: false }, dir);
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const a = makeClient("blood-blender-hdri-test-a", roots[0]);
const b = makeClient("blood-blender-hdri-test-b", roots[1]);

try {
  await a.client.connect(a.transport);
  await b.client.connect(b.transport);
  await workflow(a, roots[0]);
  await workflow(b, roots[1]);
  const sceneA = readFileSync(join(roots[0], "scene.json"));
  const sceneB = readFileSync(join(roots[1], "scene.json"));
  const renderA = readFileSync(join(roots[0], "render.png"));
  const renderB = readFileSync(join(roots[1], "render.png"));
  assert.ok(sceneA.equals(sceneB), "independent scene bytes differ");
  assert.ok(renderA.equals(renderB), "independent render bytes differ");
  const stored = JSON.parse(sceneA.toString("utf8"));
  assert.equal(stored.extensions.length, 1);
  assert.equal(stored.extensions[0].feature, "hdri");
  assert.equal(stored.extensions[0].data.image, "env.hdr");
  assert.equal(stored.settings.legacy_lighting, false);
  assert.equal(sceneA.includes("coefficients"), false);
  await call(a, "scene_render", { out: "render.png", width: 64, height: 64, ssaa: 1, shadows: false }, roots[0]);
  assert.ok(renderA.equals(readFileSync(join(roots[0], "render.png"))), "repeat render differs");
  const listed = await call(a, "scene_wave", { feature: "hdri", action: "list" }, roots[0]);
  assert.ok(JSON.stringify(listed).includes("env.hdr"));
  const rejected = await raw(a, "scene_wave", { feature: "hdri", action: "set", name: "main", data: { image: "missing.hdr" } }, roots[0]);
  assert.equal(rejected.envelope.ok, false);
  assert.ok(sceneA.equals(readFileSync(join(roots[0], "scene.json"))), "rejected HDRI changed scene");
  await call(a, "scene_wave", { feature: "hdri", action: "delete", name: "main" }, roots[0]);
  const deleted = JSON.parse(readFileSync(join(roots[0], "scene.json"), "utf8"));
  assert.equal((deleted.extensions ?? []).length, 0);
  assert.equal(deleted.settings.legacy_lighting, true);
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    independentWorkflows: 2,
    atomicError: true,
    legacyRestore: true,
    sceneSha256: sha256(sceneA),
    renderSha256: sha256(renderA),
  }, null, 2));
} finally {
  await a.client.close();
  await b.client.close();
  rmSync(temporary, { recursive: true, force: true });
}
