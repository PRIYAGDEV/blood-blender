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
const root = mkdtempSync(join(tmpdir(), "blood-blender-pathtrace-mcp-"));
const client = new Client({ name: "blood-blender-pathtrace-test", version: "1.0.0" }, { capabilities: {} });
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
  await call("scene_create", {
    materials: [
      { name: "ground", base_color: "#334455", roughness: 0.8 },
      { name: "red", base_color: "#ff5533", roughness: 0.35 },
      { name: "glass", base_color: "#ffffff", roughness: 0.08, transmission: 0.9, ior: 1.45 },
    ],
    objects: [
      { name: "ground", kind: "plane", size: 8, pos: [0, -1, 0], material: "ground" },
      { name: "cube", kind: "cube", size: 1.2, pos: [-1.2, 0, 0], material: "red" },
      { name: "glass", kind: "sphere", radius: 0.7, segments: 12, rings: 6, pos: [1.4, 0, 0], material: "glass" },
    ],
  });
  await call("scene_keyframe", { action: "set", target: "cube", frame: 0, pos: [-2, 0, 0] });
  await call("scene_keyframe", { action: "set", target: "cube", frame: 12, pos: [2, 0, 0] });
  const before = readFileSync(join(root, "scene.json"));
  const stillRequest = {
    view: "iso",
    out: "still.png",
    width: 64,
    height: 64,
    ssaa: 1,
    projection: "perspective",
    camera_pos: "4,3,6",
    look_at: "0,0,0",
    path_tracing: true,
    path_samples: 2,
    path_seed: 42,
    path_bounces: 2,
    denoise: true,
    dof_aperture: 0.05,
    dof_focus_distance: 5.5,
    tone_map: "aces",
  };
  const still = await call("scene_render", stillRequest);
  assert.equal(still.data.quality.path_tracing, true);
  assert.equal(still.data.quality.path_seed, 42);
  const stillFirst = readFileSync(join(root, "still.png"));
  await call("scene_render", stillRequest);
  assert.ok(stillFirst.equals(readFileSync(join(root, "still.png"))));
  const frameRequest = {
    frame: 6,
    view: "iso",
    out: "motion.png",
    width: 64,
    height: 64,
    ssaa: 1,
    path_tracing: true,
    path_samples: 2,
    path_seed: 42,
    path_bounces: 2,
    denoise: true,
    motion_blur: true,
    motion_shutter: 0.75,
    dof_aperture: 0.08,
    dof_focus_distance: 5,
    tone_map: "aces",
  };
  const frame = await call("scene_render_frame", frameRequest);
  assert.equal(frame.data.quality.motion_blur, true);
  const motionFirst = readFileSync(join(root, "motion.png"));
  await call("scene_render_frame", frameRequest);
  assert.ok(motionFirst.equals(readFileSync(join(root, "motion.png"))));
  assert.ok(before.equals(readFileSync(join(root, "scene.json"))));
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    sceneUnchanged: true,
    stillSha256: sha256(stillFirst),
    motionSha256: sha256(motionFirst),
  }, null, 2));
} finally {
  await client.close();
  rmSync(root, { recursive: true, force: true });
}
