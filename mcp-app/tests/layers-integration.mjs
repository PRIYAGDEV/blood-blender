import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const binary = process.env.BLOOD_BLENDER_BIN;
if (!binary) throw new Error("Set BLOOD_BLENDER_BIN to a built blood-blender binary");
const appDir = dirname(dirname(fileURLToPath(import.meta.url)));
const temporary = mkdtempSync(join(tmpdir(), "blood-blender-layers-mcp-"));
const roots = [join(temporary, "a"), join(temporary, "b")];
for (const root of roots) mkdirSync(root, { recursive: true });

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

const data = {
  layers: [
    { name: "left", objects: ["left"], passes: ["combined", "depth", "normal", "emission", "mask"] },
    { name: "right", objects: ["right"], passes: ["combined", "mask"] },
  ],
  composite: [{ layer: "left" }, { layer: "right", opacity: 0.85, mode: "over" }],
  background: "#101820",
};

async function workflow(active, dir) {
  await call(active, "scene_create", {
    materials: [
      { name: "left-mat", base_color: "#ff6038", emission: 0.5 },
      { name: "right-mat", base_color: "#44aaff", emission: 0.25 },
    ],
    objects: [
      { name: "left", kind: "cube", size: 1.5, pos: [-1.25, 0, 0], material: "left-mat" },
      { name: "right", kind: "cube", size: 1.5, pos: [1.25, 0, 0], material: "right-mat" },
    ],
    settings: { legacy_lighting: false, tone_map: "aces" },
  }, dir);
  await call(active, "scene_render_layers", {
    data,
    out: "layers",
    width: 64,
    height: 64,
    ssaa: 1,
    shadows: false,
  }, dir);
}

const files = [
  "layers-left-combined.png",
  "layers-left-depth.png",
  "layers-left-normal.png",
  "layers-left-emission.png",
  "layers-left-mask.png",
  "layers-right-combined.png",
  "layers-right-mask.png",
  "layers-composite.png",
];
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const a = makeClient("blood-blender-layers-test-a", roots[0]);
const b = makeClient("blood-blender-layers-test-b", roots[1]);

try {
  await a.client.connect(a.transport);
  await b.client.connect(b.transport);
  await workflow(a, roots[0]);
  await workflow(b, roots[1]);
  const sceneA = readFileSync(join(roots[0], "scene.json"));
  const artifactsA = files.map((file) => readFileSync(join(roots[0], file)));
  const artifactsB = files.map((file) => readFileSync(join(roots[1], file)));
  for (let i = 0; i < files.length; i++) {
    assert.ok(artifactsA[i].equals(artifactsB[i]), `${files[i]} differs across independent workflows`);
  }
  assert.equal(sceneA.includes("render_layers"), false);
  await call(a, "scene_render_layers", { data, out: "layers", width: 64, height: 64, ssaa: 1, shadows: false }, roots[0]);
  for (let i = 0; i < files.length; i++) {
    assert.ok(artifactsA[i].equals(readFileSync(join(roots[0], files[i]))), `${files[i]} differs on repeat`);
  }
  assert.ok(sceneA.equals(readFileSync(join(roots[0], "scene.json"))), "layer render mutated scene");
  const rejected = await raw(a, "scene_render_layers", {
    data: { layers: [{ name: "bad", objects: ["ghost"], passes: ["combined"] }] },
    out: "bad",
    width: 64,
    height: 64,
  }, roots[0]);
  assert.equal(rejected.envelope.ok, false);
  assert.equal(readFileSync(join(roots[0], "scene.json")).equals(sceneA), true);
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    independentWorkflows: 2,
    files: files.length,
    atomicError: true,
    sceneUnchanged: true,
    compositeSha256: sha256(artifactsA[artifactsA.length - 1]),
    depthSha256: sha256(artifactsA[1]),
  }, null, 2));
} finally {
  await a.client.close();
  await b.client.close();
  rmSync(temporary, { recursive: true, force: true });
}
