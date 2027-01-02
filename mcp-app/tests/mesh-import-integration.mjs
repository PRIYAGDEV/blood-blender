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
const temporary = mkdtempSync(join(tmpdir(), "blood-blender-mesh-import-mcp-"));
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

function binaryTriangle() {
  const bytes = Buffer.alloc(134);
  bytes.writeUInt32LE(1, 80);
  const values = [0, 0, 1, -1, -1, 0, 1, -1, 0, 0, 1, 0];
  values.forEach((value, index) => bytes.writeFloatLE(value, 84 + index * 4));
  bytes.writeUInt16LE(0, 132);
  return bytes;
}

async function workflow(active, dir) {
  await call(active, "scene_create", {
    objects: [
      { name: "first", kind: "cube", size: 2 },
      { name: "second", kind: "cube", size: 2, pos: [10, 2, -3] },
    ],
  }, dir);
  await call(active, "scene_export", { out: "scene.ply", format: "ply" }, dir);
  await call(active, "scene_export", { out: "scene.stl", format: "stl" }, dir);
  const ply = readFileSync(join(dir, "scene.ply"));
  const stl = readFileSync(join(dir, "scene.stl"));
  await call(active, "scene_export", { out: "scene.ply", format: "ply" }, dir);
  await call(active, "scene_export", { out: "scene.stl", format: "stl" }, dir);
  assert.ok(ply.equals(readFileSync(join(dir, "scene.ply"))));
  assert.ok(stl.equals(readFileSync(join(dir, "scene.stl"))));
  await call(active, "scene_create", { objects: [] }, dir);
  await call(active, "scene_import", { path: "scene.ply", name: "ply-mesh", format: "ply" }, dir);
  await call(active, "scene_export", { out: "roundtrip.ply", format: "ply" }, dir);
  assert.ok(ply.equals(readFileSync(join(dir, "roundtrip.ply"))));
  await call(active, "scene_create", { objects: [] }, dir);
  await call(active, "scene_import", { path: "scene.stl", name: "stl-mesh", format: "stl" }, dir);
  await call(active, "scene_export", { out: "roundtrip.stl", format: "stl" }, dir);
  assert.ok(stl.equals(readFileSync(join(dir, "roundtrip.stl"))));
  writeFileSync(join(dir, "binary.stl"), binaryTriangle());
  await call(active, "scene_create", { objects: [] }, dir);
  await call(active, "scene_import", { path: "binary.stl", name: "binary", format: "stl" }, dir);
  await call(active, "scene_export", { out: "binary-roundtrip.stl", format: "stl" }, dir);
  const stored = JSON.parse(readFileSync(join(dir, "scene.json"), "utf8"));
  assert.equal(stored.nodes.length, 1);
  assert.equal(stored.nodes[0].mesh.positions.length, 3);
  assert.equal(stored.nodes[0].mesh.triangles.length, 1);
  const before = readFileSync(join(dir, "scene.json"));
  writeFileSync(join(dir, "bad.ply"), "ply\nformat binary_little_endian 1.0\nend_header\n");
  const badPly = await raw(active, "scene_import", { path: "bad.ply", format: "ply" }, dir);
  assert.equal(badPly.envelope.ok, false);
  assert.match(badPly.envelope.error.message, /ASCII 1.0 only/);
  assert.ok(before.equals(readFileSync(join(dir, "scene.json"))));
  writeFileSync(join(dir, "bad.stl"), "solid x\nfacet normal 0 0 1\n");
  const badStl = await raw(active, "scene_import", { path: "bad.stl", format: "stl" }, dir);
  assert.equal(badStl.envelope.ok, false);
  assert.ok(before.equals(readFileSync(join(dir, "scene.json"))));
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const a = makeClient("blood-blender-mesh-import-test-a", roots[0]);
const b = makeClient("blood-blender-mesh-import-test-b", roots[1]);

try {
  await a.client.connect(a.transport);
  await b.client.connect(b.transport);
  await workflow(a, roots[0]);
  await workflow(b, roots[1]);
  const files = ["scene.ply", "scene.stl", "roundtrip.ply", "roundtrip.stl", "binary-roundtrip.stl", "scene.json"];
  const artifacts = files.map((file) => readFileSync(join(roots[0], file)));
  for (let i = 0; i < files.length; i++) {
    assert.ok(artifacts[i].equals(readFileSync(join(roots[1], files[i]))), `${files[i]} differs across independent workflows`);
  }
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    independentWorkflows: 2,
    plyRoundTrip: true,
    asciiStlRoundTrip: true,
    binaryStlImport: true,
    atomicErrors: 2,
    plySha256: sha256(artifacts[0]),
    stlSha256: sha256(artifacts[1]),
    binaryStlSha256: sha256(artifacts[4]),
    sceneSha256: sha256(artifacts[5]),
  }, null, 2));
} finally {
  await a.client.close();
  await b.client.close();
  rmSync(temporary, { recursive: true, force: true });
}
