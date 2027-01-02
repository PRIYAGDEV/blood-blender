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
const root = mkdtempSync(join(tmpdir(), "blood-blender-rig-mcp-"));
const client = new Client({ name: "blood-blender-rig-test", version: "1.0.0" }, { capabilities: {} });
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
  await call("scene_create", { objects: [{ name: "rigged", kind: "cube", size: 1 }] });
  await call("scene_rig", { action: "set", node: "rigged", bone: "root", head: [0, 0, 0], tail: [1, 0, 0] });
  for (let vertex = 0; vertex < 8; vertex += 1) {
    await call("scene_rig", { action: "skin", node: "rigged", bone: "root", vertex, weight: 1 });
  }
  await call("scene_rig", { action: "pose", node: "rigged", bone: "root", frame: 0, rot: [0, 0, 0] });
  await call("scene_rig", { action: "pose", node: "rigged", bone: "root", frame: 10, rot: [0, 0, 90] });
  const ik = await call("scene_rig", { action: "ik", root: [0, 0, 0], joint: [1, 0, 0], end: [2, 0, 0], target: [2, 1, 0], bend: [0, 1, 0] });
  assert.ok(ik.data.joint && ik.data.end);
  const request = { frame: 5, out: "posed.png", view: "front", width: 64, height: 64, ssaa: 1, shadows: false };
  await call("scene_render_frame", request);
  const first = readFileSync(join(root, "posed.png"));
  await call("scene_render_frame", request);
  assert.ok(first.equals(readFileSync(join(root, "posed.png"))));
  const stored = JSON.parse(readFileSync(join(root, "scene.json"), "utf8"));
  assert.equal(stored.schema_version, 10);
  assert.equal(stored.nodes[0].bones.length, 1);
  assert.equal(stored.nodes[0].skin.length, 8);
  assert.equal(stored.nodes[0].pose_keyframes.length, 2);
  console.log(JSON.stringify({
    ok: true,
    schemaVersion: stored.schema_version,
    bones: stored.nodes[0].bones.length,
    influences: stored.nodes[0].skin.length,
    poseKeys: stored.nodes[0].pose_keyframes.length,
    ik: true,
    deterministic: true,
    sha256: createHash("sha256").update(first).digest("hex"),
  }, null, 2));
} finally {
  await client.close();
  rmSync(root, { recursive: true, force: true });
}
