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
const root = mkdtempSync(join(tmpdir(), "blood-blender-refraction-mcp-"));
const client = new Client({ name: "blood-blender-refraction-test", version: "1.0.0" }, { capabilities: {} });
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
  await call("scene_create", {
    materials: [{ name: "red", base_color: "#cc3344", emission: 0.4 }],
    objects: [{ name: "background", kind: "cube", size: 3, pos: [0, 0, -1.5], scale: [1, 1, 0.2], material: "red" }],
  });
  await call("scene_add", {
    kind: "sphere",
    name: "glass",
    radius: 1.2,
    segments: 24,
    rings: 12,
    color: "#ffffff",
    roughness: 0.08,
    transmission: 0.9,
    ior: 1.5,
    thickness: 0.8,
  });
  await call("scene_op", {
    target: "glass",
    op: "material",
    transmission: 0.95,
    ior: 1.33,
    thickness: 1.2,
  });
  const request = {
    out: "glass.png",
    width: 96,
    height: 96,
    ssaa: 1,
    shadows: false,
    projection: "perspective",
    camera_pos: "0,0,6",
    look_at: "0,0,0",
  };
  await call("scene_render", request);
  const first = readFileSync(join(root, "glass.png"));
  await call("scene_render", request);
  assert.ok(first.equals(readFileSync(join(root, "glass.png"))));
  const frameRequest = { frame: 0, out: "frame.png", view: "front", width: 96, height: 96, ssaa: 1, shadows: false };
  await call("scene_render_frame", frameRequest);
  const frame = readFileSync(join(root, "frame.png"));
  await call("scene_render_frame", frameRequest);
  assert.ok(frame.equals(readFileSync(join(root, "frame.png"))));
  await call("scene_op", { target: "glass", op: "material", transmission: 0 });
  await call("scene_render", { ...request, out: "opaque.png" });
  assert.ok(!first.equals(readFileSync(join(root, "opaque.png"))));
  const stored = JSON.parse(readFileSync(join(root, "scene.json"), "utf8"));
  assert.equal(stored.schema_version, 10);
  const glass = stored.materials.find((material) => material.name.startsWith("glass"));
  assert.equal(glass.transmission ?? 0, 0);
  assert.equal(glass.ior, 1.33);
  assert.equal(glass.thickness, 1.2);
  console.log(JSON.stringify({
    ok: true,
    schemaVersion: stored.schema_version,
    flatAddAndOp: true,
    deterministic: true,
    transmissionChangesImage: true,
    stillSha256: createHash("sha256").update(first).digest("hex"),
    frameSha256: createHash("sha256").update(frame).digest("hex"),
  }, null, 2));
} finally {
  await client.close();
  rmSync(root, { recursive: true, force: true });
}
