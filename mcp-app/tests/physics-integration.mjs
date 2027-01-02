import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const binary = process.env.BLOOD_BLENDER_BIN;
if (!binary) throw new Error("Set BLOOD_BLENDER_BIN to a built blood-blender binary");
const appDir = dirname(dirname(fileURLToPath(import.meta.url)));
const root = mkdtempSync(join(tmpdir(), "blood-blender-physics-mcp-"));
const client = new Client({ name: "blood-blender-physics-test", version: "1.0.0" }, { capabilities: {} });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["server.mjs"],
  cwd: appDir,
  env: { ...process.env, BLOOD_BLENDER_BIN: binary, BLOOD_BLENDER_DIR: root },
  stderr: "pipe",
});
transport.stderr?.on("data", (chunk) => process.stderr.write(chunk));

async function call(name, args) {
  const result = await client.callTool({ name, arguments: { dir: root, ...args } });
  const envelope = JSON.parse(result.content[0].text);
  assert.equal(result.isError, false, `${name}: ${result.content[0].text}`);
  assert.equal(envelope.ok, true, `${name}: ${result.content[0].text}`);
  return envelope;
}

try {
  await client.connect(transport);
  await call("scene_create", { objects: [
    { name: "ball", kind: "sphere", radius: 0.5, segments: 12, rings: 6 },
    { name: "cloth", kind: "plane", size: 1, divisions: 2, pos: [0, 2, 0] },
  ] });
  await call("scene_physics", { action: "body", node: "ball", mass: 1, velocity: [0.5, 0, 0], gravity: true, restitution: 0.5 });
  await call("scene_physics", { action: "cloth", node: "cloth", pinned: [0, 1, 2], gravity: true, damping: 0.98, stiffness: 0.5 });
  const request = { frame: 4, out: "physics.png", view: "iso", width: 64, height: 64, ssaa: 1, shadows: false };
  await call("scene_render_frame", request);
  const first = readFileSync(join(root, "physics.png"));
  await call("scene_render_frame", request);
  assert.ok(first.equals(readFileSync(join(root, "physics.png"))));
  const stored = JSON.parse(readFileSync(join(root, "scene.json"), "utf8"));
  assert.equal(stored.schema_version, 10);
  assert.equal(stored.bodies.length, 1);
  assert.equal(stored.cloth.length, 1);
  assert.deepEqual(stored.cloth[0].pinned, [0, 1, 2]);
  const baked = await call("scene_physics", { action: "bake", node: "ball", start: 0, end: 4 });
  assert.equal(baked.data.keys, 5);
  const bakedScene = JSON.parse(readFileSync(join(root, "scene.json"), "utf8"));
  assert.equal((bakedScene.bodies ?? []).length, 0);
  assert.equal(bakedScene.nodes.find((node) => node.name === "ball").keyframes.length, 5);
  await call("scene_render_frame", request);
  assert.ok(first.equals(readFileSync(join(root, "physics.png"))));
  console.log(JSON.stringify({
    ok: true,
    schemaVersion: stored.schema_version,
    rigidBodies: stored.bodies.length,
    clothSimulators: stored.cloth.length,
    bakedKeyframes: baked.data.keys,
    deterministic: true,
    sha256: createHash("sha256").update(first).digest("hex"),
  }, null, 2));
} finally {
  await client.close();
  rmSync(root, { recursive: true, force: true });
}
