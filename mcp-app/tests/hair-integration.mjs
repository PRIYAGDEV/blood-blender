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
const root = mkdtempSync(join(tmpdir(), "blood-blender-hair-mcp-"));
const client = new Client({ name: "blood-blender-hair-test", version: "1.0.0" }, { capabilities: {} });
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
  await call("scene_create", {
    materials: [{ name: "fur", base_color: "#b86b3d", roughness: 0.7 }],
    objects: [{ name: "sphere", kind: "sphere", material: "fur", segments: 16, rings: 8 }],
  });
  await call("scene_wave", {
    feature: "hair",
    action: "set",
    name: "fur-strands",
    data: { target: "sphere", count: 16, length: 0.7, radius: 0.025, bend: 0.35, segments: 3, sides: 4, seed: 42, material: "fur" },
  });
  const stored = JSON.parse(readFileSync(join(root, "scene.json"), "utf8"));
  assert.equal(stored.nodes.length, 1);
  assert.equal(stored.extensions[0].feature, "hair");
  const inspectResult = await client.callTool({ name: "scene_inspect", arguments: { dir: root } });
  assert.equal(inspectResult.isError, false);
  const inspected = JSON.parse(inspectResult.content[0].text);
  const strands = inspected.nodes.find((node) => node.name === "fur-strands");
  assert.ok(strands);
  assert.equal(strands.flags.triangles, 512);
  const listed = await call("scene_wave", { feature: "hair", action: "list" });
  assert.ok(JSON.stringify(listed).includes("fur-strands"));
  const request = { out: "hair.png", width: 64, height: 64, ssaa: 1 };
  await call("scene_render", request);
  const first = readFileSync(join(root, "hair.png"));
  await call("scene_render", request);
  assert.ok(first.equals(readFileSync(join(root, "hair.png"))));
  const before = readFileSync(join(root, "scene.json"));
  const rejected = await raw("scene_wave", { feature: "hair", action: "set", name: "fur-strands", data: { target: "ghost" } });
  assert.equal(rejected.envelope.ok, false);
  assert.ok(before.equals(readFileSync(join(root, "scene.json"))));
  await call("scene_wave", { feature: "hair", action: "delete", name: "fur-strands" });
  await call("scene_render", { ...request, out: "plain.png" });
  assert.ok(!first.equals(readFileSync(join(root, "plain.png"))));
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    atomicError: true,
    triangles: strands.flags.triangles,
    sha256: createHash("sha256").update(first).digest("hex"),
  }, null, 2));
} finally {
  await client.close();
  rmSync(root, { recursive: true, force: true });
}
