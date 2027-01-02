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
const temporary = mkdtempSync(join(tmpdir(), "blood-blender-paint-mcp-"));
const roots = [join(temporary, "a"), join(temporary, "b")];
for (const root of roots) mkdirSync(root, { recursive: true });
const client = new Client({ name: "blood-blender-paint-test", version: "1.0.0" }, { capabilities: {} });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["server.mjs"],
  cwd: appDir,
  env: { ...process.env, BLOOD_BLENDER_BIN: binary, BLOOD_BLENDER_DIR: roots[0] },
  stderr: "pipe",
});
transport.stderr?.on("data", (chunk) => process.stderr.write(chunk));

async function raw(name, args, dir = roots[0], activeClient = client) {
  const result = await activeClient.callTool({ name, arguments: { dir, ...args } });
  return { result, envelope: JSON.parse(result.content[0].text) };
}

async function call(name, args, dir = roots[0], activeClient = client) {
  const { result, envelope } = await raw(name, args, dir, activeClient);
  assert.equal(result.isError, false, `${name}: ${result.content[0].text}`);
  assert.equal(envelope.ok, true, `${name}: ${result.content[0].text}`);
  return envelope;
}

const stroke = {
  target: "mesh",
  uv: [0.32, 0.68, 0],
  radius: 0.22,
  strength: 0.9,
  color: "#ff6038",
  brush: "noise",
  seed: 17,
  image: "painted.png",
  resolution: 16,
};

async function workflow(dir, activeClient = client) {
  await call("scene_create", {
    materials: [{ name: "paint", base_color: "#204060", roughness: 0.45 }],
    objects: [{ name: "mesh", kind: "cube", size: 2, material: "paint" }],
  }, dir, activeClient);
  await call("scene_wave", { feature: "paint", action: "set", name: "stroke", data: stroke }, dir, activeClient);
  await call("scene_render", { out: "render.png", width: 64, height: 64, ssaa: 1, shadows: false }, dir, activeClient);
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

try {
  await client.connect(transport);
  await workflow(roots[0]);
  const clientB = new Client({ name: "blood-blender-paint-test-b", version: "1.0.0" }, { capabilities: {} });
  const transportB = new StdioClientTransport({
    command: process.execPath,
    args: ["server.mjs"],
    cwd: appDir,
    env: { ...process.env, BLOOD_BLENDER_BIN: binary, BLOOD_BLENDER_DIR: roots[1] },
    stderr: "pipe",
  });
  transportB.stderr?.on("data", (chunk) => process.stderr.write(chunk));
  try {
    await clientB.connect(transportB);
    await workflow(roots[1], clientB);
  } finally {
    await clientB.close();
  }
  const sceneA = readFileSync(join(roots[0], "scene.json"));
  const sceneB = readFileSync(join(roots[1], "scene.json"));
  const textureA = readFileSync(join(roots[0], "painted.png"));
  const textureB = readFileSync(join(roots[1], "painted.png"));
  const renderA = readFileSync(join(roots[0], "render.png"));
  const renderB = readFileSync(join(roots[1], "render.png"));
  assert.ok(sceneA.equals(sceneB), "independent scene bytes differ");
  assert.ok(textureA.equals(textureB), "independent painted texture bytes differ");
  assert.ok(renderA.equals(renderB), "independent render bytes differ");
  const stored = JSON.parse(sceneA.toString("utf8"));
  assert.equal(stored.extensions.length, 1);
  assert.equal(stored.extensions[0].feature, "paint");
  assert.equal(stored.extensions[0].data.affected > 0, true);
  assert.equal(stored.materials[0].texture.image, "painted.png");
  assert.equal(sceneA.includes("base_asset"), false);
  await call("scene_render", { out: "render.png", width: 64, height: 64, ssaa: 1, shadows: false }, roots[0]);
  assert.ok(renderA.equals(readFileSync(join(roots[0], "render.png"))), "repeat render differs");
  const listed = await call("scene_wave", { feature: "paint", action: "list" }, roots[0]);
  assert.ok(JSON.stringify(listed).includes("stroke"));
  const rejected = await raw("scene_wave", { feature: "paint", action: "set", name: "stroke", data: stroke }, roots[0]);
  assert.equal(rejected.envelope.ok, false);
  assert.ok(sceneA.equals(readFileSync(join(roots[0], "scene.json"))), "rejected stroke changed scene");
  assert.ok(textureA.equals(readFileSync(join(roots[0], "painted.png"))), "rejected stroke changed texture");
  await call("scene_wave", { feature: "paint", action: "delete", name: "stroke" }, roots[0]);
  const deleted = JSON.parse(readFileSync(join(roots[0], "scene.json"), "utf8"));
  assert.equal((deleted.extensions ?? []).length, 0);
  assert.equal(deleted.materials[0].texture.image, "painted.png");
  assert.ok(textureA.equals(readFileSync(join(roots[0], "painted.png"))), "delete removed painted texture");
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    independentWorkflows: 2,
    atomicError: true,
    deletePreservesPaint: true,
    affected: stored.extensions[0].data.affected,
    sceneSha256: sha256(sceneA),
    textureSha256: sha256(textureA),
    renderSha256: sha256(renderA),
  }, null, 2));
} finally {
  await client.close();
  rmSync(temporary, { recursive: true, force: true });
}
