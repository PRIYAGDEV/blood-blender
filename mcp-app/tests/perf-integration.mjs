import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const binary = process.env.BLOOD_BLENDER_BIN;
if (!binary) throw new Error("Set BLOOD_BLENDER_BIN to a built blood-blender binary");
const appDir = dirname(dirname(fileURLToPath(import.meta.url)));
const temporary = mkdtempSync(join(tmpdir(), "blood-blender-perf-mcp-"));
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

const objects = [
  { name: "ground", kind: "plane", size: 20, pos: [0, -1, 0], material: "ground" },
  { name: "sphere", kind: "sphere", radius: 0.65, segments: 16, rings: 8, pos: [0, 0, 0], material: "orange" },
];
for (let i = 0; i < 12; i++) {
  objects.push({
    name: `cube-${String(i).padStart(2, "0")}`,
    kind: "cube",
    size: 0.65,
    pos: [(i % 4 - 1.5) * 1.5, 0, (Math.floor(i / 4) - 1) * 1.5],
    material: i % 2 ? "blue" : "orange",
  });
}

const render = {
  width: 48,
  height: 32,
  projection: "perspective",
  camera_pos: "6,4,8",
  look_at: "0,0,0",
  path_samples: 2,
  path_seed: 42,
  path_bounces: 2,
  denoise: true,
  motion_blur: false,
  legacy_lighting: false,
  tone_map: "aces",
  exposure: 1,
  bloom_intensity: 0,
};

async function perf(active, dir, data, out, overrides = {}) {
  return call(active, "scene_perf_render", { data, out, ...render, ...overrides }, dir);
}

async function workflow(active, dir) {
  await call(active, "scene_create", {
    materials: [
      { name: "ground", base_color: "#26384a", roughness: 0.8 },
      { name: "orange", base_color: "#ff6038", metallic: 0.15, roughness: 0.35 },
      { name: "blue", base_color: "#44aaff", metallic: 0.35, roughness: 0.28 },
    ],
    objects,
    settings: { legacy_lighting: false, tone_map: "aces" },
  }, dir);
  const accelerated = await perf(active, dir, { tile_size: 17, bvh: true }, "perf.png");
  const linear = await perf(active, dir, { tile_size: 64, bvh: false }, "linear.png");
  return { accelerated: accelerated.data.stats, linear: linear.data.stats };
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const a = makeClient("blood-blender-perf-test-a", roots[0]);
const b = makeClient("blood-blender-perf-test-b", roots[1]);

try {
  await a.client.connect(a.transport);
  await b.client.connect(b.transport);
  const statsA = await workflow(a, roots[0]);
  const statsB = await workflow(b, roots[1]);
  assert.deepEqual(statsA, statsB, "independent statistics differ");
  assert.equal(statsA.accelerated.tiles, 6);
  assert.equal(statsA.linear.tiles, 1);
  assert.equal(statsA.accelerated.bvh, true);
  assert.equal(statsA.linear.bvh, false);
  assert.ok(statsA.accelerated.node_tests > 0);
  assert.equal(statsA.linear.node_tests, 0);
  assert.ok(statsA.accelerated.triangle_tests < statsA.linear.triangle_tests);
  const sceneA = readFileSync(join(roots[0], "scene.json"));
  const sceneB = readFileSync(join(roots[1], "scene.json"));
  assert.ok(sceneA.equals(sceneB), "independent scene bytes differ");
  for (const file of ["perf.png", "linear.png"]) {
    assert.ok(readFileSync(join(roots[0], file)).equals(readFileSync(join(roots[1], file))), `${file} differs across independent workflows`);
  }
  const png = readFileSync(join(roots[0], "perf.png"));
  assert.ok(png.equals(readFileSync(join(roots[0], "linear.png"))), "tile size or BVH changed pixels");
  const repeated = await perf(a, roots[0], { tile_size: 17, bvh: true }, "perf.png");
  assert.deepEqual(repeated.data.stats, statsA.accelerated);
  assert.ok(png.equals(readFileSync(join(roots[0], "perf.png"))), "repeat render differs");
  assert.ok(sceneA.equals(readFileSync(join(roots[0], "scene.json"))), "performance render mutated scene");
  const badTile = await raw(a, "scene_perf_render", { data: { tile_size: 0 }, out: "bad-tile.png", ...render }, roots[0]);
  assert.equal(badTile.envelope.ok, false);
  assert.match(badTile.envelope.error.message, /tile_size must be between 1 and 512/);
  const badPath = await raw(a, "scene_perf_render", { data: {}, out: "bad-path.png", ...render, path_tracing: false, denoise: false }, roots[0]);
  assert.equal(badPath.envelope.ok, false);
  assert.match(badPath.envelope.error.message, /requires path_tracing: true/);
  const badMotion = await raw(a, "scene_perf_render", { data: {}, out: "bad-motion.png", ...render, path_tracing: true, denoise: false, motion_blur: true }, roots[0]);
  assert.equal(badMotion.envelope.ok, false);
  assert.match(badMotion.envelope.error.message, /supports one scene per call/);
  for (const file of ["bad-tile.png", "bad-path.png", "bad-motion.png"]) {
    assert.equal(existsSync(join(roots[0], file)), false, `${file} was written after an error`);
  }
  assert.ok(png.equals(readFileSync(join(roots[0], "perf.png"))));
  assert.ok(sceneA.equals(readFileSync(join(roots[0], "scene.json"))));
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    independentWorkflows: 2,
    defaultPathTracing: true,
    tileSizeInvariant: true,
    bvhInvariant: true,
    atomicErrors: 3,
    sceneUnchanged: true,
    renderSha256: sha256(png),
    sceneSha256: sha256(sceneA),
    accelerated: statsA.accelerated,
    linear: statsA.linear,
  }, null, 2));
} finally {
  await a.client.close();
  await b.client.close();
  rmSync(temporary, { recursive: true, force: true });
}
