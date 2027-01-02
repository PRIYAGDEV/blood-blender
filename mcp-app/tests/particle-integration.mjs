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
const root = mkdtempSync(join(tmpdir(), "blood-blender-particle-mcp-"));
const client = new Client({ name: "blood-blender-particle-test", version: "1.0.0" }, { capabilities: {} });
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
    materials: [{ name: "hot", base_color: "#ffcc66", emission: 2 }],
    objects: [{ name: "target", kind: "cube", size: 2, material: "hot" }],
  });
  await call("scene_particle", {
    action: "set",
    name: "sparks",
    kind: "surface",
    target: "target",
    count: 8,
    lifetime: 24,
    velocity: [0, 1, 0],
    gravity: false,
    size: 0.1,
    material: "hot",
    seed: 42,
  });
  const listed = await call("scene_particle", { action: "list" });
  assert.equal(listed.data.length, 1);
  assert.equal(listed.data[0].name, "sparks");
  assert.equal(listed.data[0].seed, 42);
  const request = { frame: 12, out: "particle.png", width: 64, height: 64, ssaa: 1 };
  await call("scene_render_frame", request);
  const first = readFileSync(join(root, "particle.png"));
  await call("scene_render_frame", request);
  const second = readFileSync(join(root, "particle.png"));
  assert.ok(first.equals(second));
  await call("scene_particle", { action: "delete", name: "sparks" });
  const empty = await call("scene_particle", { action: "list" });
  assert.equal(empty.data.length, 0);
  console.log(JSON.stringify({
    ok: true,
    tool: "scene_particle",
    deterministic: true,
    sha256: createHash("sha256").update(first).digest("hex"),
  }, null, 2));
} finally {
  await client.close();
  rmSync(root, { recursive: true, force: true });
}
