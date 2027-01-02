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
const temporary = mkdtempSync(join(tmpdir(), "blood-blender-constraint-mcp-"));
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

async function setConstraint(active, dir, name, data) {
  return call(active, "scene_wave", { feature: "constraint", action: "set", name, data }, dir);
}

async function workflow(active, dir) {
  await call(active, "scene_create", {
    objects: [
      { name: "source", kind: "cube", pos: [4, 0, 0], color: "#ff8040" },
      { name: "copy", kind: "cube", pos: [-4, 0, 0], color: "#40a0ff" },
      { name: "track", kind: "cube", pos: [0, 3, 0], color: "#70d080" },
      { name: "limit", kind: "cube", pos: [10, 0, 0], color: "#c080ff" },
      { name: "cycle_a", kind: "cube", pos: [0, -3, 0] },
      { name: "cycle_b", kind: "cube", pos: [2, -3, 0] },
    ],
  }, dir);
  await setConstraint(active, dir, "copy_location", {
    target: "copy", kind: "copy_location", source: "source", offset: [0, 1, 0], influence: 0.5,
  });
  await setConstraint(active, dir, "track", {
    target: "track", kind: "track_to", source: "source", track_axis: "z",
  });
  await setConstraint(active, dir, "limit", {
    target: "limit", kind: "limit_distance", source: "source", distance: 2, influence: 0.5,
  });
  const stored = JSON.parse(readFileSync(join(dir, "scene.json"), "utf8"));
  const constraints = stored.extensions.filter((extension) => extension.feature === "constraint");
  assert.equal(constraints.length, 3);
  assert.deepEqual(stored.nodes.find((node) => node.name === "limit").transform.pos, { x: 10, y: 0, z: 0 });
  const request = { out: "constraint.png", width: 96, height: 96, ssaa: 1, shadows: false };
  await call(active, "scene_render", request, dir);
  const first = readFileSync(join(dir, "constraint.png"));
  await call(active, "scene_render", request, dir);
  assert.ok(first.equals(readFileSync(join(dir, "constraint.png"))));
  await call(active, "scene_export", { out: "constraint.obj", format: "obj" }, dir);
  await setConstraint(active, dir, "cycle_a_copy", { target: "cycle_a", kind: "copy_location", source: "cycle_b" });
  const sceneBefore = readFileSync(join(dir, "scene.json"));
  const historyBefore = readFileSync(join(dir, ".history.json"));
  const cycle = await raw(active, "scene_wave", {
    feature: "constraint", action: "set", name: "cycle_b_copy",
    data: { target: "cycle_b", kind: "copy_location", source: "cycle_a" },
  }, dir);
  assert.equal(cycle.envelope.ok, false);
  assert.match(cycle.envelope.error.message, /cycle/);
  assert.ok(sceneBefore.equals(readFileSync(join(dir, "scene.json"))));
  assert.ok(historyBefore.equals(readFileSync(join(dir, ".history.json"))));
  const missing = await raw(active, "scene_wave", {
    feature: "constraint", action: "set", name: "missing",
    data: { target: "ghost", kind: "copy_location", source: "source" },
  }, dir);
  assert.equal(missing.envelope.ok, false);
  assert.equal(missing.envelope.error.code, "not_found");
  assert.ok(sceneBefore.equals(readFileSync(join(dir, "scene.json"))));
  assert.ok(historyBefore.equals(readFileSync(join(dir, ".history.json"))));
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const a = makeClient("blood-blender-constraint-test-a", roots[0]);
const b = makeClient("blood-blender-constraint-test-b", roots[1]);
try {
  await a.client.connect(a.transport);
  await b.client.connect(b.transport);
  await workflow(a, roots[0]);
  await workflow(b, roots[1]);
  const files = ["scene.json", ".history.json", "constraint.obj", "constraint.png"];
  const artifacts = files.map((file) => readFileSync(join(roots[0], file)));
  for (let i = 0; i < files.length; i++) {
    assert.ok(artifacts[i].equals(readFileSync(join(roots[1], files[i]))), `${files[i]} differs across workflows`);
  }
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    independentWorkflows: 2,
    kinds: ["copy_location", "track_to", "limit_distance"],
    repeatRenderEqual: true,
    atomicErrors: ["cycle", "missing_reference"],
    sceneSha256: sha256(artifacts[0]),
    objSha256: sha256(artifacts[2]),
    renderSha256: sha256(artifacts[3]),
  }, null, 2));
} finally {
  await a.client.close();
  await b.client.close();
  rmSync(temporary, { recursive: true, force: true });
}
