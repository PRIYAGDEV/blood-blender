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
const root = mkdtempSync(join(tmpdir(), "blood-blender-geometry-mcp-"));
const client = new Client({ name: "blood-blender-geometry-test", version: "1.0.0" }, { capabilities: {} });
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
    { id: "source", op: "cube", inputs: { size: 1 } },
    { id: "array", op: "array", inputs: { count: 3, offset: [1.5, 0, 0] } },
    { id: "move", op: "transform", inputs: { pos: [0, 0.5, 0] } },
  ],
  edges: [
    { from: "source", to: "array", input: 0 },
    { from: "array", to: "move", input: 0 },
  ],
  output: "move",
  material: "red",
};

try {
  await client.connect(transport);
  await call("scene_create", { materials: [{ name: "red", base_color: "#ff6038", roughness: 0.35 }], objects: [] });
  await call("scene_wave", { feature: "geometry", action: "set", name: "graph", data: graph });
  const stored = JSON.parse(readFileSync(join(root, "scene.json"), "utf8"));
  assert.equal(stored.nodes.length, 0);
  assert.equal(stored.extensions[0].feature, "geometry");
  const inspectResult = await client.callTool({ name: "scene_inspect", arguments: { dir: root } });
  const inspected = JSON.parse(inspectResult.content[0].text);
  assert.equal(inspected.nodes[0].name, "graph");
  assert.equal(inspected.nodes[0].flags.triangles, 36);
  const request = { out: "geometry.png", width: 64, height: 64, ssaa: 1 };
  await call("scene_render", request);
  const first = readFileSync(join(root, "geometry.png"));
  await call("scene_render", request);
  assert.ok(first.equals(readFileSync(join(root, "geometry.png"))));
  const before = readFileSync(join(root, "scene.json"));
  const reordered = {
    material: "red",
    output: "move",
    edges: [...graph.edges].reverse(),
    nodes: graph.nodes.map((node) => ({ inputs: node.inputs, op: node.op, id: node.id })),
  };
  await call("scene_wave", { feature: "geometry", action: "set", name: "graph", data: reordered });
  assert.ok(before.equals(readFileSync(join(root, "scene.json"))));
  const cycle = {
    nodes: [{ id: "a", op: "transform", inputs: {} }, { id: "b", op: "transform", inputs: {} }],
    edges: [{ from: "a", to: "b", input: 0 }, { from: "b", to: "a", input: 0 }],
    output: "a",
  };
  const rejected = await raw("scene_wave", { feature: "geometry", action: "set", name: "graph", data: cycle });
  assert.equal(rejected.envelope.ok, false);
  assert.match(rejected.envelope.error.message, /cycle/);
  assert.ok(before.equals(readFileSync(join(root, "scene.json"))));
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    canonical: true,
    atomicError: true,
    compactScene: true,
    triangles: inspected.nodes[0].flags.triangles,
    sha256: createHash("sha256").update(first).digest("hex"),
  }, null, 2));
} finally {
  await client.close();
  rmSync(root, { recursive: true, force: true });
}
