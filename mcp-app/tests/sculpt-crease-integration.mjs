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
const temporary = mkdtempSync(join(tmpdir(), "blood-blender-sculpt-crease-mcp-"));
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
    objects: [{ name: "sphere", kind: "sphere", segments: 16, rings: 8 }],
  }, dir);
  const before = JSON.parse(readFileSync(join(dir, "scene.json"), "utf8"));
  await call(active, "scene_wave", {
    feature: "sculpt",
    action: "set",
    name: "crease",
    data: {
      target: "sphere",
      brush: "crease",
      center: [0, 1, 0],
      radius: 0.75,
      strength: 0.35,
      falloff: "linear",
      normal: [0, 1, 0],
    },
  }, dir);
  const stored = JSON.parse(readFileSync(join(dir, "scene.json"), "utf8"));
  assert.notDeepEqual(stored.nodes[0].mesh.positions, before.nodes[0].mesh.positions);
  assert.equal(stored.extensions[0].data.brush, "crease");
  assert.equal(stored.extensions[0].data.falloff, "linear");
  assert.ok(stored.extensions[0].data.affected > 0);
  const request = { out: "crease.png", width: 96, height: 96, ssaa: 1, shadows: false };
  await call(active, "scene_render", request, dir);
  const first = readFileSync(join(dir, "crease.png"));
  await call(active, "scene_render", request, dir);
  assert.ok(first.equals(readFileSync(join(dir, "crease.png"))));
  await call(active, "scene_export", { out: "crease.obj", format: "obj" }, dir);
  const sceneBefore = readFileSync(join(dir, "scene.json"));
  const historyBefore = readFileSync(join(dir, ".history.json"));
  const rejected = await raw(active, "scene_wave", {
    feature: "sculpt",
    action: "set",
    name: "bad",
    data: { target: "sphere", brush: "crease", falloff: "bogus" },
  }, dir);
  assert.equal(rejected.envelope.ok, false);
  assert.match(rejected.envelope.error.message, /falloff/);
  assert.ok(sceneBefore.equals(readFileSync(join(dir, "scene.json"))));
  assert.ok(historyBefore.equals(readFileSync(join(dir, ".history.json"))));
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const a = makeClient("blood-blender-sculpt-crease-test-a", roots[0]);
const b = makeClient("blood-blender-sculpt-crease-test-b", roots[1]);
try {
  await a.client.connect(a.transport);
  await b.client.connect(b.transport);
  await workflow(a, roots[0]);
  await workflow(b, roots[1]);
  const files = ["scene.json", ".history.json", "crease.obj", "crease.png"];
  const artifacts = files.map((file) => readFileSync(join(roots[0], file)));
  for (let i = 0; i < files.length; i++) {
    assert.ok(artifacts[i].equals(readFileSync(join(roots[1], files[i]))), `${files[i]} differs across workflows`);
  }
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    independentWorkflows: 2,
    brush: "crease",
    falloff: "linear",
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
