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
const temporary = mkdtempSync(join(tmpdir(), "blood-blender-proportional-mcp-"));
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

async function workflow(active, dir) {
  await call(active, "scene_create", {
    objects: [
      { name: "mesh", kind: "cube" },
      { name: "target", kind: "cube", pos: [4, 0, 0] },
    ],
  }, dir);
  const before = JSON.parse(readFileSync(join(dir, "scene.json"), "utf8"));
  await call(active, "scene_op", {
    target: "mesh",
    op: "proportional",
    pos: "0.1,0,0",
    center: [0, 0, 0],
    radius: 10,
    falloff: "linear",
  }, dir);
  const edited = JSON.parse(readFileSync(join(dir, "scene.json"), "utf8"));
  assert.notDeepEqual(edited.nodes[0].mesh.positions, before.nodes[0].mesh.positions);
  assert.deepEqual(edited.nodes[0].transform.pos, { x: 0, y: 0, z: 0 });
  await call(active, "scene_op", {
    target: "mesh",
    op: "subdivide",
    levels: 1,
    proportional: true,
    pos: "0.05,0,0",
    radius: 10,
    falloff: "constant",
  }, dir);
  await call(active, "scene_op", {
    target: "mesh",
    op: "transform",
    pos: "0.6,-0.6,1.4",
    snap: "grid",
    grid: 1,
  }, dir);
  const grid = JSON.parse(readFileSync(join(dir, "scene.json"), "utf8"));
  assert.deepEqual(grid.nodes[0].transform.pos, { x: 1, y: -1, z: 1 });
  for (const snap of ["vertex", "edge", "face"]) {
    await call(active, "scene_op", {
      target: "mesh",
      op: "transform",
      pos: "0.2,0.2,0.2",
      center: [0, 0, 0],
      snap,
      snap_target: "target",
    }, dir);
  }
  const request = { out: "proportional.png", width: 96, height: 96, ssaa: 1, shadows: false };
  await call(active, "scene_render", request, dir);
  const first = readFileSync(join(dir, "proportional.png"));
  await call(active, "scene_render", request, dir);
  assert.ok(first.equals(readFileSync(join(dir, "proportional.png"))));
  await call(active, "scene_export", { out: "proportional.obj", format: "obj" }, dir);
  const sceneBefore = readFileSync(join(dir, "scene.json"));
  const historyBefore = readFileSync(join(dir, ".history.json"));
  const rejected = await raw(active, "scene_op", {
    target: "mesh",
    op: "transform",
    snap: "vertex",
    snap_target: "ghost",
  }, dir);
  assert.equal(rejected.envelope.ok, false);
  assert.equal(rejected.envelope.error.code, "not_found");
  assert.ok(sceneBefore.equals(readFileSync(join(dir, "scene.json"))));
  assert.ok(historyBefore.equals(readFileSync(join(dir, ".history.json"))));
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const a = makeClient("blood-blender-proportional-test-a", roots[0]);
const b = makeClient("blood-blender-proportional-test-b", roots[1]);
try {
  await a.client.connect(a.transport);
  await b.client.connect(b.transport);
  await workflow(a, roots[0]);
  await workflow(b, roots[1]);
  const files = ["scene.json", ".history.json", "proportional.obj", "proportional.png"];
  const artifacts = files.map((file) => readFileSync(join(roots[0], file)));
  for (let i = 0; i < files.length; i++) {
    assert.ok(artifacts[i].equals(readFileSync(join(roots[1], files[i]))), `${files[i]} differs across workflows`);
  }
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    independentWorkflows: 2,
    proportional: true,
    modellingPostProcess: true,
    snapModes: ["grid", "vertex", "edge", "face"],
    atomicError: true,
    sceneSha256: sha256(artifacts[0]),
    objSha256: sha256(artifacts[2]),
    renderSha256: sha256(artifacts[3]),
  }, null, 2));
} finally {
  await a.client.close();
  await b.client.close();
  rmSync(temporary, { recursive: true, force: true });
}
