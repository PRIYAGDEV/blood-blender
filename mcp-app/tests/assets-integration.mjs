import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const binary = process.env.BLOOD_BLENDER_BIN;
if (!binary) throw new Error("Set BLOOD_BLENDER_BIN to a built blood-blender binary");
const appDir = dirname(dirname(fileURLToPath(import.meta.url)));
const temporary = mkdtempSync(join(tmpdir(), "blood-blender-assets-mcp-"));
const roots = [join(temporary, "a"), join(temporary, "b")];
for (const root of roots) mkdirSync(join(root, "input"), { recursive: true });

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

const data = { root: ".", out: "browser", recursive: true, width: 32, height: 32 };
const files = ["browser/index.json", "browser/thumbnails/000000.png", "browser/thumbnails/000001.png", "browser/thumbnails/000002.png"];

async function workflow(active, dir) {
  await call(active, "scene_create", { objects: [{ name: "cube", kind: "cube", color: "#ff6038" }] }, dir);
  await call(active, "scene_export", { out: "cube.obj", format: "obj" }, dir);
  await call(active, "scene_render", { out: "preview.png", width: 64, height: 64, ssaa: 1, shadows: false }, dir);
  const indexed = await call(active, "scene_asset_index", { data }, dir);
  assert.equal(indexed.data.count, 3);
  assert.deepEqual(indexed.data.assets.map((asset) => asset.kind), ["obj", "png", "scene"]);
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const a = makeClient("blood-blender-assets-test-a", roots[0]);
const b = makeClient("blood-blender-assets-test-b", roots[1]);

try {
  await a.client.connect(a.transport);
  await b.client.connect(b.transport);
  const dirs = roots.map((root) => join(root, "input"));
  await workflow(a, dirs[0]);
  await workflow(b, dirs[1]);
  const sceneA = readFileSync(join(dirs[0], "scene.json"));
  const historyA = readFileSync(join(dirs[0], ".history.json"));
  const artifactsA = files.map((file) => readFileSync(join(dirs[0], file)));
  const artifactsB = files.map((file) => readFileSync(join(dirs[1], file)));
  for (let i = 0; i < files.length; i++) {
    assert.ok(artifactsA[i].equals(artifactsB[i]), `${files[i]} differs across independent workflows`);
  }
  await call(a, "scene_asset_index", { data }, dirs[0]);
  for (let i = 0; i < files.length; i++) {
    assert.ok(artifactsA[i].equals(readFileSync(join(dirs[0], files[i]))), `${files[i]} differs on repeat`);
  }
  assert.ok(sceneA.equals(readFileSync(join(dirs[0], "scene.json"))), "asset index mutated scene");
  assert.ok(historyA.equals(readFileSync(join(dirs[0], ".history.json"))), "asset index mutated history");
  const index = JSON.parse(artifactsA[0].toString("utf8"));
  assert.equal(index.count, 3);
  assert.equal(index.assets[0].path, "cube.obj");
  assert.equal(index.assets[1].source_width, 64);
  assert.equal(index.assets[2].objects, 1);
  assert.ok(index.assets.every((asset) => /^[0-9a-f]{64}$/.test(asset.sha256)));
  writeFileSync(join(dirs[0], "bad.obj"), "not an obj\n");
  const rejected = await raw(a, "scene_asset_index", { data: { root: ".", out: "bad", width: 32, height: 32 } }, dirs[0]);
  assert.equal(rejected.envelope.ok, false);
  assert.equal(existsSync(join(dirs[0], "bad")), false);
  assert.ok(sceneA.equals(readFileSync(join(dirs[0], "scene.json"))));
  assert.ok(historyA.equals(readFileSync(join(dirs[0], ".history.json"))));
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    independentWorkflows: 2,
    assets: 3,
    atomicError: true,
    sceneUnchanged: true,
    historyUnchanged: true,
    indexSha256: sha256(artifactsA[0]),
    thumbnailsSha256: artifactsA.slice(1).map(sha256),
  }, null, 2));
} finally {
  await a.client.close();
  await b.client.close();
  rmSync(temporary, { recursive: true, force: true });
}
