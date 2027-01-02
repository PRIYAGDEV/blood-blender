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
const root = mkdtempSync(join(tmpdir(), "blood-blender-sculpt-mcp-"));
const client = new Client({ name: "blood-blender-sculpt-test", version: "1.0.0" }, { capabilities: {} });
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
  await call("scene_create", { objects: [{ name: "sphere", kind: "sphere", segments: 16, rings: 8 }] });
  const beforeStroke = JSON.parse(readFileSync(join(root, "scene.json"), "utf8"));
  await call("scene_wave", {
    feature: "sculpt",
    action: "set",
    name: "stroke",
    data: { target: "sphere", brush: "inflate", center: [0, 1, 0], radius: 0.75, strength: 0.35 },
  });
  const stored = JSON.parse(readFileSync(join(root, "scene.json"), "utf8"));
  assert.notDeepEqual(stored.nodes[0].mesh.positions, beforeStroke.nodes[0].mesh.positions);
  assert.equal(stored.extensions[0].feature, "sculpt");
  assert.ok(stored.extensions[0].data.affected > 0);
  const request = { out: "sculpt.png", width: 64, height: 64, ssaa: 1 };
  await call("scene_render", request);
  const first = readFileSync(join(root, "sculpt.png"));
  const beforeRender = readFileSync(join(root, "scene.json"));
  await call("scene_render", request);
  assert.ok(first.equals(readFileSync(join(root, "sculpt.png"))));
  assert.ok(beforeRender.equals(readFileSync(join(root, "scene.json"))));
  const listed = await call("scene_wave", { feature: "sculpt", action: "list" });
  assert.ok(JSON.stringify(listed).includes("affected"));
  const rejected = await raw("scene_wave", { feature: "sculpt", action: "set", name: "bad", data: { target: "ghost" } });
  assert.equal(rejected.envelope.ok, false);
  assert.ok(beforeRender.equals(readFileSync(join(root, "scene.json"))));
  const duplicate = await raw("scene_wave", {
    feature: "sculpt",
    action: "set",
    name: "stroke",
    data: { target: "sphere", brush: "inflate", center: [0, 1, 0], radius: 0.75, strength: 0.35 },
  });
  assert.equal(duplicate.envelope.ok, false);
  assert.ok(beforeRender.equals(readFileSync(join(root, "scene.json"))));
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    noAccumulation: true,
    atomicError: true,
    affected: stored.extensions[0].data.affected,
    sha256: createHash("sha256").update(first).digest("hex"),
  }, null, 2));
} finally {
  await client.close();
  rmSync(root, { recursive: true, force: true });
}
