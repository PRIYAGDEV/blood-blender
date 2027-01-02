import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const binary = process.env.BLOOD_BLENDER_BIN;
if (!binary) throw new Error("Set BLOOD_BLENDER_BIN to a built blood-blender binary");
const appDir = dirname(dirname(fileURLToPath(import.meta.url)));
const proofDir = join(appDir, "..", "proof");
const root = mkdtempSync(join(tmpdir(), "blood-blender-texture-mcp-"));
for (const kind of ["albedo", "normal", "bump"]) {
  copyFileSync(join(proofDir, `milestone-3-${kind}.png`), join(root, `${kind}.png`));
}
const client = new Client({ name: "blood-blender-texture-test", version: "1.0.0" }, { capabilities: {} });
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
    materials: [{
      name: "textured",
      base_color: "#ffffff",
      roughness: 0.35,
      texture: {
        image: "albedo.png",
        normal_image: "normal.png",
        bump_image: "bump.png",
        repeat: [2, 2, 1],
        offset: [0, 0, 0],
        normal_strength: 0.8,
        bump_strength: 0.6,
      },
    }],
    objects: [{ name: "cube", kind: "cube", size: 2, material: "textured" }],
  });
  await call("scene_add", {
    kind: "plane",
    name: "ground",
    size: 200,
    pos: "0,-1.05,0",
    color: "#202830",
    texture: "albedo.png",
    normal_texture: "normal.png",
    bump_texture: "bump.png",
    texture_repeat: [4, 4, 1],
    texture_offset: "0,0,0",
    normal_strength: 0.4,
    bump_strength: 0.3,
  });
  await call("scene_op", {
    target: "ground",
    op: "material",
    texture_offset: [0.25, 0.125, 0],
    bump_strength: 0.5,
  });
  const request = {
    out: "textured.png",
    width: 96,
    height: 96,
    ssaa: 1,
    projection: "perspective",
    camera_pos: "4,3,4",
    look_at: "0,0,0",
  };
  await call("scene_render", request);
  const first = readFileSync(join(root, "textured.png"));
  await call("scene_render", request);
  const second = readFileSync(join(root, "textured.png"));
  assert.ok(first.equals(second));
  const frameRequest = { ...request, frame: 0, out: "frame.png" };
  await call("scene_render_frame", frameRequest);
  const frame = readFileSync(join(root, "frame.png"));
  await call("scene_render_frame", frameRequest);
  assert.ok(frame.equals(readFileSync(join(root, "frame.png"))));
  const stored = JSON.parse(readFileSync(join(root, "scene.json"), "utf8"));
  assert.equal(stored.schema_version, 10);
  assert.equal(stored.materials[0].texture.image, "albedo.png");
  assert.equal(stored.materials[0].texture.base_asset, undefined);
  console.log(JSON.stringify({
    ok: true,
    schemaVersion: stored.schema_version,
    nestedMaterial: true,
    flatAddAndOp: true,
    deterministic: true,
    stillSha256: createHash("sha256").update(first).digest("hex"),
    frameSha256: createHash("sha256").update(frame).digest("hex"),
  }, null, 2));
} finally {
  await client.close();
  rmSync(root, { recursive: true, force: true });
}
