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
const root = mkdtempSync(join(tmpdir(), "blood-blender-retopo-mcp-"));
const client = new Client({ name: "blood-blender-retopo-test", version: "1.0.0" }, { capabilities: {} });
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

try {
  await client.connect(transport);
  await call("scene_create", { objects: [{ name: "source", kind: "sphere", segments: 16, rings: 8 }] });
  await call("scene_wave", {
    feature: "retopo",
    action: "set",
    name: "low",
    data: { target: "source", resolution: 4, ratio: 0.5, smooth: 0.1 },
  });
  const stored = JSON.parse(readFileSync(join(root, "scene.json"), "utf8"));
  assert.equal(stored.nodes.length, 1);
  assert.equal(stored.nodes[0].name, "source");
  assert.equal(stored.extensions[0].feature, "retopo");
  const inspectResult = await client.callTool({ name: "scene_inspect", arguments: { dir: root } });
  const inspected = JSON.parse(inspectResult.content[0].text);
  assert.equal(inspected.nodes.length, 2);
  const low = inspected.nodes.find((node) => node.name === "low");
  assert.ok(low);
  assert.equal(low.flags.triangles, stored.extensions[0].data.output_triangles);
  const request = { out: "retopo.png", width: 64, height: 64, ssaa: 1 };
  await call("scene_render", request);
  const first = readFileSync(join(root, "retopo.png"));
  await call("scene_render", request);
  assert.ok(first.equals(readFileSync(join(root, "retopo.png"))));
  const before = readFileSync(join(root, "scene.json"));
  const rejected = await raw("scene_wave", { feature: "retopo", action: "set", name: "bad", data: { target: "ghost" } });
  assert.equal(rejected.envelope.ok, false);
  assert.ok(before.equals(readFileSync(join(root, "scene.json"))));
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    atomicError: true,
    compactScene: true,
    sourceTriangles: stored.extensions[0].data.source_triangles,
    outputTriangles: stored.extensions[0].data.output_triangles,
    sha256: createHash("sha256").update(first).digest("hex"),
  }, null, 2));
} finally {
  await client.close();
  rmSync(root, { recursive: true, force: true });
}
