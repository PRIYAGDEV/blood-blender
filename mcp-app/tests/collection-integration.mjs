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
const temporary = mkdtempSync(join(tmpdir(), "blood-blender-collection-mcp-"));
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

async function setCollection(active, dir, name, data) {
  return call(active, "scene_wave", { feature: "collection", action: "set", name, data }, dir);
}

function collections(dir) {
  const scene = JSON.parse(readFileSync(join(dir, "scene.json"), "utf8"));
  return Object.fromEntries(scene.extensions.filter((extension) => extension.feature === "collection").map((extension) => [extension.name, extension.data]));
}

async function workflow(active, dir) {
  await call(active, "scene_create", {
    objects: [
      { name: "a", kind: "cube", pos: [-3, 0, 0], color: "#ff8040" },
      { name: "b", kind: "cube", pos: [0, 0, 0], color: "#40a0ff" },
      { name: "c", kind: "cube", pos: [3, 0, 0], color: "#70d080" },
    ],
  }, dir);
  await setCollection(active, dir, "root", { objects: ["a"] });
  await setCollection(active, dir, "child", { parent: "root", objects: ["b"] });
  await setCollection(active, dir, "other", { objects: ["c"] });
  await setCollection(active, dir, "other", { objects: ["b", "c"] });
  let stored = collections(dir);
  assert.deepEqual(stored.root.objects, ["a"]);
  assert.deepEqual(stored.child.objects, []);
  assert.deepEqual(stored.other.objects, ["b", "c"]);
  await setCollection(active, dir, "child", { objects: ["b"] });
  stored = collections(dir);
  assert.deepEqual(stored.child.objects, ["b"]);
  assert.deepEqual(stored.other.objects, ["c"]);
  await setCollection(active, dir, "root", { hidden: true });
  const request = {
    width: 96, height: 96, ssaa: 1, shadows: false,
    path_tracing: true, path_samples: 2, path_seed: 7, path_bounces: 2, denoise: true,
  };
  await call(active, "scene_render", { ...request, out: "hidden.png" }, dir);
  const hidden = readFileSync(join(dir, "hidden.png"));
  await call(active, "scene_render", { ...request, out: "hidden.png" }, dir);
  assert.ok(hidden.equals(readFileSync(join(dir, "hidden.png"))));
  await setCollection(active, dir, "root", { hidden: false });
  await call(active, "scene_render", { ...request, out: "visible.png" }, dir);
  const visible = readFileSync(join(dir, "visible.png"));
  assert.ok(!hidden.equals(visible));
  await setCollection(active, dir, "root", { hidden: true });
  await call(active, "scene_render", { ...request, out: "hidden-final.png" }, dir);
  assert.ok(hidden.equals(readFileSync(join(dir, "hidden-final.png"))));
  await call(active, "scene_export", { out: "collection.obj", format: "obj" }, dir);
  const sceneBefore = readFileSync(join(dir, "scene.json"));
  const historyBefore = readFileSync(join(dir, ".history.json"));
  const cycle = await raw(active, "scene_wave", {
    feature: "collection", action: "set", name: "root", data: { parent: "child" },
  }, dir);
  assert.equal(cycle.envelope.ok, false);
  assert.match(cycle.envelope.error.message, /cycle/);
  assert.ok(sceneBefore.equals(readFileSync(join(dir, "scene.json"))));
  assert.ok(historyBefore.equals(readFileSync(join(dir, ".history.json"))));
  const missing = await raw(active, "scene_wave", {
    feature: "collection", action: "set", name: "bad", data: { objects: ["ghost"] },
  }, dir);
  assert.equal(missing.envelope.ok, false);
  assert.equal(missing.envelope.error.code, "not_found");
  const deleted = await raw(active, "scene_wave", {
    feature: "collection", action: "delete", name: "root",
  }, dir);
  assert.equal(deleted.envelope.ok, false);
  assert.match(deleted.envelope.error.message, /child/);
  assert.ok(sceneBefore.equals(readFileSync(join(dir, "scene.json"))));
  assert.ok(historyBefore.equals(readFileSync(join(dir, ".history.json"))));
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const a = makeClient("blood-blender-collection-test-a", roots[0]);
const b = makeClient("blood-blender-collection-test-b", roots[1]);
try {
  await a.client.connect(a.transport);
  await b.client.connect(b.transport);
  await workflow(a, roots[0]);
  await workflow(b, roots[1]);
  const files = ["scene.json", ".history.json", "collection.obj", "hidden.png", "visible.png", "hidden-final.png"];
  const artifacts = files.map((file) => readFileSync(join(roots[0], file)));
  for (let i = 0; i < files.length; i++) {
    assert.ok(artifacts[i].equals(readFileSync(join(roots[1], files[i]))), `${files[i]} differs across workflows`);
  }
  assert.ok(artifacts[3].equals(artifacts[5]));
  assert.ok(!artifacts[3].equals(artifacts[4]));
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    independentWorkflows: 2,
    nestedCollections: true,
    membershipMoves: true,
    inheritedVisibility: true,
    repeatRenderEqual: true,
    atomicErrors: ["cycle", "missing_reference", "delete_with_child"],
    sceneSha256: sha256(artifacts[0]),
    objSha256: sha256(artifacts[2]),
    hiddenRenderSha256: sha256(artifacts[3]),
    visibleRenderSha256: sha256(artifacts[4]),
  }, null, 2));
} finally {
  await a.client.close();
  await b.client.close();
  rmSync(temporary, { recursive: true, force: true });
}
