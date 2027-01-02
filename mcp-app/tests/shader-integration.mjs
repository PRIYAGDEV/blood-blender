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
const root = mkdtempSync(join(tmpdir(), "blood-blender-shader-mcp-"));
const client = new Client({ name: "blood-blender-shader-test", version: "1.0.0" }, { capabilities: {} });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["server.mjs"],
  cwd: appDir,
  env: { ...process.env, BLOOD_BLENDER_BIN: binary, BLOOD_BLENDER_DIR: root },
  stderr: "pipe",
});
transport.stderr?.on("data", (chunk) => process.stderr.write(chunk));

async function raw(name, args) {
  const result = await client.callTool({ name, arguments: { dir: root, ...args } });
  return { result, envelope: JSON.parse(result.content[0].text) };
}

async function call(name, args) {
  const { result, envelope } = await raw(name, args);
  assert.equal(result.isError, false, `${name}: ${result.content[0].text}`);
  assert.equal(envelope.ok, true, `${name}: ${result.content[0].text}`);
  return envelope;
}

const graph = {
  nodes: [
    { id: "warm", op: "rgb", inputs: { color: "#ff6038" } },
    { id: "cool", op: "rgb", inputs: { color: "#44aaff" } },
    { id: "noise", op: "noise", inputs: { scale: 4, seed: 42 } },
    { id: "mix", op: "mix", inputs: {} },
    { id: "out", op: "principled", inputs: { metallic: 0.35, roughness: 0.25, emission: 0.15 } },
  ],
  edges: [
    { from: "warm", to: "mix", input: "a" },
    { from: "cool", to: "mix", input: "b" },
    { from: "noise", to: "mix", input: "factor" },
    { from: "mix", to: "out", input: "base_color" },
  ],
  output: "out",
  target: "cube",
  resolution: 8,
};

try {
  await client.connect(transport);
  await call("scene_create", {
    materials: [{ name: "old", base_color: "#224466", roughness: 0.8 }],
    objects: [{ name: "cube", kind: "cube", material: "old" }],
  });
  await call("scene_wave", { feature: "shader", action: "set", name: "shader", data: graph });
  const stored = JSON.parse(readFileSync(join(root, "scene.json"), "utf8"));
  assert.equal(stored.nodes[0].material, "shader__material");
  assert.equal(stored.materials[1].metallic, 0.35);
  assert.equal(stored.materials[1].texture.image, "shader://shader__material");
  assert.equal(stored.materials[1].texture.pixels, undefined);
  assert.equal(stored.extensions[0].feature, "shader");
  const request = { out: "shader.png", width: 64, height: 64, ssaa: 1 };
  await call("scene_render", request);
  const first = readFileSync(join(root, "shader.png"));
  await call("scene_render", request);
  assert.ok(first.equals(readFileSync(join(root, "shader.png"))));
  const before = readFileSync(join(root, "scene.json"));
  const cycle = {
    nodes: [
      { id: "a", op: "math", inputs: { operation: "add" } },
      { id: "b", op: "math", inputs: { operation: "add" } },
      { id: "out", op: "principled", inputs: {} },
    ],
    edges: [{ from: "a", to: "b", input: "a" }, { from: "b", to: "a", input: "a" }],
    output: "out",
    target: "cube",
  };
  const rejected = await raw("scene_wave", { feature: "shader", action: "set", name: "shader", data: cycle });
  assert.equal(rejected.envelope.ok, false);
  assert.match(rejected.envelope.error.message, /cycle/);
  assert.ok(before.equals(readFileSync(join(root, "scene.json"))));
  await call("scene_wave", { feature: "shader", action: "delete", name: "shader" });
  await call("scene_render", { ...request, out: "plain.png" });
  assert.ok(!first.equals(readFileSync(join(root, "plain.png"))));
  const restored = JSON.parse(readFileSync(join(root, "scene.json"), "utf8"));
  assert.equal(restored.nodes[0].material, "old");
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    atomicError: true,
    compactTexture: true,
    restoredMaterial: true,
    sha256: createHash("sha256").update(first).digest("hex"),
  }, null, 2));
} finally {
  await client.close();
  rmSync(root, { recursive: true, force: true });
}
