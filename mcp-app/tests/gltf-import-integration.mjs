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
const temporary = mkdtempSync(join(tmpdir(), "blood-blender-gltf-import-mcp-"));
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
    materials: [{ name: "paint", base_color: "#ff6038", metallic: 0.25, roughness: 0.4, alpha: 0.8 }],
    objects: [
      { name: "first", kind: "cube", size: 2, material: "paint" },
      { name: "second", kind: "cube", size: 2, pos: [4, 0, 0], material: "paint" },
    ],
  }, dir);
  await call(active, "scene_export", { out: "scene.gltf", format: "gltf" }, dir);
  const original = readFileSync(join(dir, "scene.gltf"));
  const document = JSON.parse(original.toString("utf8"));
  assert.equal(document.meshes[0].primitives[0].attributes.TEXCOORD_0, 2);
  assert.equal(document.materials[0].pbrMetallicRoughness.metallicFactor, 0.25);
  assert.equal(document.materials[0].pbrMetallicRoughness.roughnessFactor, 0.4);
  assert.equal(document.materials[0].pbrMetallicRoughness.baseColorFactor[3], 0.8);
  await call(active, "scene_export", { out: "scene.gltf", format: "gltf" }, dir);
  assert.ok(original.equals(readFileSync(join(dir, "scene.gltf"))));
  await call(active, "scene_create", { objects: [] }, dir);
  await call(active, "scene_import", { path: "scene.gltf", name: "", format: "gltf" }, dir);
  await call(active, "scene_export", { out: "roundtrip.gltf", format: "gltf" }, dir);
  assert.ok(original.equals(readFileSync(join(dir, "roundtrip.gltf"))));
  const stored = JSON.parse(readFileSync(join(dir, "scene.json"), "utf8"));
  assert.equal(stored.nodes.length, 2);
  assert.equal(stored.materials.length, 1);
  assert.equal(stored.materials[0].metallic, 0.25);
  assert.equal(stored.materials[0].roughness, 0.4);
  assert.equal(stored.materials[0].alpha, 0.8);
  assert.equal(stored.nodes[0].mesh.uvs.length, stored.nodes[0].mesh.positions.length);
  const before = readFileSync(join(dir, "scene.json"));
  writeFileSync(join(dir, "external.gltf"), JSON.stringify({ asset: { version: "2.0" }, buffers: [{ byteLength: 4, uri: "external.bin" }] }));
  const external = await raw(active, "scene_import", { path: "external.gltf", format: "gltf" }, dir);
  assert.equal(external.envelope.ok, false);
  assert.match(external.envelope.error.message, /external glTF buffers are not supported/);
  assert.ok(before.equals(readFileSync(join(dir, "scene.json"))));
  writeFileSync(join(dir, "binary.gltf"), Buffer.from("glTF-binary"));
  const binaryResult = await raw(active, "scene_import", { path: "binary.gltf", format: "gltf" }, dir);
  assert.equal(binaryResult.envelope.ok, false);
  assert.match(binaryResult.envelope.error.message, /binary glTF GLB is not supported/);
  assert.ok(before.equals(readFileSync(join(dir, "scene.json"))));
  const transformed = JSON.parse(original.toString("utf8"));
  transformed.nodes[0].translation = [0, 0, 0];
  writeFileSync(join(dir, "transformed.gltf"), JSON.stringify(transformed));
  const hierarchy = await raw(active, "scene_import", { path: "transformed.gltf", format: "gltf" }, dir);
  assert.equal(hierarchy.envelope.ok, false);
  assert.match(hierarchy.envelope.error.message, /transforms and hierarchies are not supported/);
  assert.ok(before.equals(readFileSync(join(dir, "scene.json"))));
  await call(active, "scene_create", {
    materials: [{ name: "paint", base_color: "#000000" }],
    objects: [],
  }, dir);
  const conflictBefore = readFileSync(join(dir, "scene.json"));
  const conflict = await raw(active, "scene_import", { path: "scene.gltf", name: "", format: "gltf" }, dir);
  assert.equal(conflict.envelope.ok, false);
  assert.match(conflict.envelope.error.message, /conflicts with an existing material/);
  assert.ok(conflictBefore.equals(readFileSync(join(dir, "scene.json"))));
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const a = makeClient("blood-blender-gltf-import-test-a", roots[0]);
const b = makeClient("blood-blender-gltf-import-test-b", roots[1]);

try {
  await a.client.connect(a.transport);
  await b.client.connect(b.transport);
  await workflow(a, roots[0]);
  await workflow(b, roots[1]);
  const files = ["scene.gltf", "roundtrip.gltf", "scene.json"];
  const artifacts = files.map((file) => readFileSync(join(roots[0], file)));
  for (let i = 0; i < files.length; i++) {
    assert.ok(artifacts[i].equals(readFileSync(join(roots[1], files[i]))), `${files[i]} differs across independent workflows`);
  }
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    independentWorkflows: 2,
    exactRoundTrip: true,
    uv: true,
    pbr: true,
    sharedMaterials: true,
    atomicErrors: 4,
    gltfSha256: sha256(artifacts[0]),
    sceneSha256: sha256(artifacts[2]),
  }, null, 2));
} finally {
  await a.client.close();
  await b.client.close();
  rmSync(temporary, { recursive: true, force: true });
}
