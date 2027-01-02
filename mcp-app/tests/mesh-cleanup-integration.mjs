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
const temporary = mkdtempSync(join(tmpdir(), "blood-blender-mesh-cleanup-mcp-"));
const roots = [join(temporary, "a"), join(temporary, "b")];
for (const root of roots) mkdirSync(root, { recursive: true });

const duplicateQuad = `v 0 0 0
v 1 0 0
v 1 1 0
v 0 1 0
v 0.0001 0 0
f 1 2 3
f 1 3 4
f 5 2 3
`;
const openCube = `v -1 -1 -1
v 1 -1 -1
v 1 1 -1
v -1 1 -1
v -1 -1 1
v 1 -1 1
v 1 1 1
v -1 1 1
f 2 3 7
f 2 7 6
f 1 2 6
f 1 6 5
f 4 8 7
f 4 7 3
f 1 4 3
f 1 3 2
f 5 6 7
f 5 7 8
`;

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
  writeFileSync(join(dir, "duplicate.obj"), duplicateQuad);
  writeFileSync(join(dir, "open-cube.obj"), openCube);
  await call(active, "scene_create", { objects: [] }, dir);
  await call(active, "scene_import", { path: "duplicate.obj", name: "welded", format: "obj" }, dir);
  await call(active, "scene_op", { target: "welded", op: "transform", pos: "-2,0,0" }, dir);
  await call(active, "scene_op", { target: "welded", op: "weld", epsilon: 0.001 }, dir);
  await call(active, "scene_op", { target: "welded", op: "uv", mode: "planar", axis: "z" }, dir);
  await call(active, "scene_op", { target: "welded", op: "color", color: "#ff8040" }, dir);
  await call(active, "scene_import", { path: "open-cube.obj", name: "filled", format: "obj" }, dir);
  await call(active, "scene_op", { target: "filled", op: "transform", pos: "2,0,0" }, dir);
  await call(active, "scene_op", { target: "filled", op: "fill_holes" }, dir);
  await call(active, "scene_op", { target: "filled", op: "uv", mode: "spherical", axis: "y" }, dir);
  await call(active, "scene_op", { target: "filled", op: "color", color: "#40a0ff" }, dir);

  const stored = JSON.parse(readFileSync(join(dir, "scene.json"), "utf8"));
  const welded = stored.nodes.find((node) => node.name === "welded");
  const filled = stored.nodes.find((node) => node.name === "filled");
  assert.equal(welded.mesh.positions.length, 4);
  assert.equal(welded.mesh.triangles.length, 2);
  assert.equal(welded.mesh.uvs.length, 4);
  assert.equal(filled.mesh.positions.length, 8);
  assert.equal(filled.mesh.triangles.length, 12);
  assert.equal(filled.mesh.uvs.length, 8);

  const request = { out: "proof.png", view: "iso", width: 128, height: 96, ssaa: 1, shadows: false, quality: true };
  await call(active, "scene_render", request, dir);
  const firstRender = readFileSync(join(dir, "proof.png"));
  await call(active, "scene_render", request, dir);
  assert.ok(firstRender.equals(readFileSync(join(dir, "proof.png"))));
  await call(active, "scene_export", { out: "scene.obj", format: "obj" }, dir);
  const firstExport = readFileSync(join(dir, "scene.obj"));
  await call(active, "scene_export", { out: "scene.obj", format: "obj" }, dir);
  assert.ok(firstExport.equals(readFileSync(join(dir, "scene.obj"))));

  const beforeScene = readFileSync(join(dir, "scene.json"));
  const beforeHistory = readFileSync(join(dir, ".history.json"));
  const missing = await raw(active, "scene_op", { target: "ghost", op: "weld", epsilon: 0.001 }, dir);
  assert.equal(missing.envelope.ok, false);
  assert.equal(missing.envelope.error.code, "not_found");
  assert.ok(beforeScene.equals(readFileSync(join(dir, "scene.json"))));
  assert.ok(beforeHistory.equals(readFileSync(join(dir, ".history.json"))));
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const a = makeClient("blood-blender-mesh-cleanup-test-a", roots[0]);
const b = makeClient("blood-blender-mesh-cleanup-test-b", roots[1]);

try {
  await a.client.connect(a.transport);
  await b.client.connect(b.transport);
  await workflow(a, roots[0]);
  await workflow(b, roots[1]);
  const files = ["scene.json", "scene.obj", "proof.png", ".history.json"];
  const artifacts = files.map((file) => readFileSync(join(roots[0], file)));
  for (let i = 0; i < files.length; i++) {
    assert.ok(artifacts[i].equals(readFileSync(join(roots[1], files[i]))), `${files[i]} differs across independent workflows`);
  }
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    independentWorkflows: 2,
    welded: { vertices: 4, triangles: 2 },
    filled: { vertices: 8, triangles: 12, watertight: true },
    uvModes: ["planar", "spherical"],
    atomicErrors: 1,
    sceneSha256: sha256(artifacts[0]),
    objSha256: sha256(artifacts[1]),
    renderSha256: sha256(artifacts[2]),
  }, null, 2));
} finally {
  await a.client.close();
  await b.client.close();
  rmSync(temporary, { recursive: true, force: true });
}
