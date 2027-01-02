import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const binary = process.env.BLOOD_BLENDER_BIN;
if (!binary) throw new Error("Set BLOOD_BLENDER_BIN to a built blood-blender binary");
const appDir = dirname(dirname(fileURLToPath(import.meta.url)));
const root = mkdtempSync(join(tmpdir(), "blood-blender-interop-mcp-"));
const client = new Client({ name: "blood-blender-interop-test", version: "1.0.0" }, { capabilities: {} });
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

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

try {
  await client.connect(transport);
  await call("scene_create", { objects: [{ name: "cube", kind: "cube", size: 2 }] });
  await call("scene_export", { out: "scene.fbx", format: "fbx" });
  await call("scene_export", { out: "scene.usda", format: "usda" });
  const fbx = readFileSync(join(root, "scene.fbx"));
  const usda = readFileSync(join(root, "scene.usda"));
  await call("scene_export", { out: "scene.fbx", format: "fbx" });
  await call("scene_export", { out: "scene.usda", format: "usda" });
  assert.ok(fbx.equals(readFileSync(join(root, "scene.fbx"))));
  assert.ok(usda.equals(readFileSync(join(root, "scene.usda"))));
  await call("scene_create", { objects: [] });
  await call("scene_import", { path: "scene.fbx", name: "cube", format: "fbx" });
  await call("scene_export", { out: "roundtrip.fbx", format: "fbx" });
  assert.ok(fbx.equals(readFileSync(join(root, "roundtrip.fbx"))));
  await call("scene_create", { objects: [] });
  await call("scene_import", { path: "scene.usda", name: "cube", format: "usda" });
  await call("scene_export", { out: "roundtrip.usda", format: "usda" });
  assert.ok(usda.equals(readFileSync(join(root, "roundtrip.usda"))));
  copyFileSync(resolve(appDir, "..", "proof", "milestone-9-quad.blend"), join(root, "quad.blend"));
  await call("scene_import", { path: "quad.blend", name: "quad", format: "blend" });
  const stored = JSON.parse(readFileSync(join(root, "scene.json"), "utf8"));
  const quad = stored.nodes.find((node) => node.name === "quad");
  assert.ok(quad);
  assert.equal(quad.mesh.positions.length, 4);
  assert.equal(quad.mesh.triangles.length, 2);
  const before = readFileSync(join(root, "scene.json"));
  writeFileSync(join(root, "binary.fbx"), "Kaydara FBX Binary");
  const rejected = await client.callTool({ name: "scene_import", arguments: { dir: root, path: "binary.fbx", format: "fbx" } });
  const envelope = JSON.parse(rejected.content[0].text);
  assert.equal(envelope.ok, false);
  assert.match(envelope.error.message, /binary FBX is not supported/);
  assert.ok(before.equals(readFileSync(join(root, "scene.json"))));
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    fbxRoundTrip: true,
    usdaRoundTrip: true,
    blendMeshes: 1,
    blendTriangles: quad.mesh.triangles.length,
    fbxSha256: sha256(fbx),
    usdaSha256: sha256(usda),
  }, null, 2));
} finally {
  await client.close();
  rmSync(root, { recursive: true, force: true });
}
