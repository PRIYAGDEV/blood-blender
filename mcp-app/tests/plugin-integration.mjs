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
const temporary = mkdtempSync(join(tmpdir(), "blood-blender-plugin-mcp-"));
const roots = [join(temporary, "a"), join(temporary, "b")];
for (const root of roots) mkdirSync(root, { recursive: true });

const manifest = {
  schema_version: 1,
  name: "studio-helpers",
  version: "1.0.0",
  description: "Deterministic test actions",
  permissions: ["scene.read", "scene.write", "render.write"],
  actions: [
    { name: "inspect", method: "inspect", permission: "scene.read", params: {} },
    { name: "make-cube", method: "create_scene", permission: "scene.write", params: { objects: [{ name: "cube", kind: "cube", color: "#ff6038" }] }, allow: ["objects"] },
    { name: "render", method: "render", permission: "render.write", params: { out: "plugin.png", width: 64, height: 64, ssaa: 1, shadows: false }, allow: ["out"] },
  ],
};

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

async function plugin(active, dir, data) {
  return call(active, "scene_plugin", { data }, dir);
}

async function workflow(active, root) {
  writeFileSync(join(root, "manifest.json"), JSON.stringify(manifest));
  const installed = await plugin(active, root, { action: "install", manifest: "manifest.json" });
  assert.equal(installed.data.enabled, false);
  const disabled = await raw(active, "scene_plugin", { data: { action: "invoke", name: "studio-helpers", action_name: "inspect" } }, root);
  assert.equal(disabled.envelope.ok, false);
  assert.equal(disabled.envelope.error.code, "permission_denied");
  await plugin(active, root, { action: "enable", name: "studio-helpers" });
  const created = await plugin(active, root, { action: "invoke", name: "studio-helpers", action_name: "make-cube" });
  assert.equal(created.data.created, true);
  const historyBeforeRender = readFileSync(join(root, ".history.json"));
  await plugin(active, root, { action: "invoke", name: "studio-helpers", action_name: "render", input: { out: join(root, "plugin.png") } });
  assert.ok(historyBeforeRender.equals(readFileSync(join(root, ".history.json"))), "render invocation mutated history");
  const denied = await raw(active, "scene_plugin", { data: { action: "invoke", name: "studio-helpers", action_name: "render", input: { width: 128 } } }, root);
  assert.equal(denied.envelope.ok, false);
  assert.equal(denied.envelope.error.code, "permission_denied");
  const sceneBeforeBad = readFileSync(join(root, "scene.json"));
  const bad = await raw(active, "scene_plugin", { data: { action: "invoke", name: "studio-helpers", action_name: "make-cube", input: { objects: "bad" } } }, root);
  assert.equal(bad.envelope.ok, false);
  assert.ok(sceneBeforeBad.equals(readFileSync(join(root, "scene.json"))), "failed invocation mutated scene");
  const listed = await plugin(active, root, { action: "list" });
  assert.equal(listed.data.count, 1);
  assert.equal(listed.data.plugins[0].enabled, true);
  assert.equal(listed.data.plugins[0].actions.length, 3);
  const registry = readFileSync(join(root, ".plugins.json"));
  await plugin(active, root, { action: "list" });
  assert.ok(registry.equals(readFileSync(join(root, ".plugins.json"))), "list mutated registry");
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const a = makeClient("blood-blender-plugin-test-a", roots[0]);
const b = makeClient("blood-blender-plugin-test-b", roots[1]);

try {
  await a.client.connect(a.transport);
  await b.client.connect(b.transport);
  await workflow(a, roots[0]);
  await workflow(b, roots[1]);
  const files = [".plugins.json", "scene.json", "plugin.png"];
  const artifacts = files.map((file) => readFileSync(join(roots[0], file)));
  for (let i = 0; i < files.length; i++) {
    assert.ok(artifacts[i].equals(readFileSync(join(roots[1], files[i]))), `${files[i]} differs across independent workflows`);
  }
  await plugin(a, roots[0], { action: "disable", name: "studio-helpers" });
  const disabled = await raw(a, "scene_plugin", { data: { action: "invoke", name: "studio-helpers", action_name: "inspect" } }, roots[0]);
  assert.equal(disabled.envelope.error.code, "permission_denied");
  await plugin(a, roots[0], { action: "remove", name: "studio-helpers" });
  const empty = await plugin(a, roots[0], { action: "list" });
  assert.equal(empty.data.count, 0);
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    independentWorkflows: 2,
    disabledByDefault: true,
    permissionDenials: true,
    rawMethodError: true,
    removed: true,
    registrySha256: sha256(artifacts[0]),
    sceneSha256: sha256(artifacts[1]),
    renderSha256: sha256(artifacts[2]),
  }, null, 2));
} finally {
  await a.client.close();
  await b.client.close();
  rmSync(temporary, { recursive: true, force: true });
}
