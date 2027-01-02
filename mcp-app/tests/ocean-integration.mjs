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
const root = mkdtempSync(join(tmpdir(), "blood-blender-ocean-mcp-"));
const client = new Client({ name: "blood-blender-ocean-test", version: "1.0.0" }, { capabilities: {} });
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
  await call("scene_wave", {
    feature: "ocean",
    action: "set",
    name: "ocean",
    data: { size: 6, resolution: 8, amplitude: 0.3, choppiness: 0.6, wind_speed: 1.2, wind_direction: 45, seed: 42, color: "#1f6f8b" },
  });
  const stored = JSON.parse(readFileSync(join(root, "scene.json"), "utf8"));
  assert.equal(stored.nodes.length, 0);
  assert.equal(stored.materials.length, 1);
  assert.equal(stored.extensions[0].feature, "ocean");
  const inspectResult = await client.callTool({ name: "scene_inspect", arguments: { dir: root } });
  const inspected = JSON.parse(inspectResult.content[0].text);
  assert.equal(inspected.nodes[0].name, "ocean");
  assert.equal(inspected.nodes[0].flags.triangles, 128);
  const frame0 = { frame: 0, out: "ocean-0.png", width: 64, height: 64, ssaa: 1 };
  const frame12 = { frame: 12, out: "ocean-12.png", width: 64, height: 64, ssaa: 1 };
  await call("scene_render_frame", frame0);
  await call("scene_render_frame", frame12);
  const first = readFileSync(join(root, "ocean-0.png"));
  const later = readFileSync(join(root, "ocean-12.png"));
  assert.ok(!first.equals(later));
  await call("scene_render_frame", frame12);
  assert.ok(later.equals(readFileSync(join(root, "ocean-12.png"))));
  const before = readFileSync(join(root, "scene.json"));
  const rejected = await raw("scene_wave", { feature: "ocean", action: "set", name: "ocean", data: { amplitude: 9 } });
  assert.equal(rejected.envelope.ok, false);
  assert.ok(before.equals(readFileSync(join(root, "scene.json"))));
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    animated: true,
    atomicError: true,
    compactScene: true,
    triangles: inspected.nodes[0].flags.triangles,
    sha256: createHash("sha256").update(later).digest("hex"),
  }, null, 2));
} finally {
  await client.close();
  rmSync(root, { recursive: true, force: true });
}
