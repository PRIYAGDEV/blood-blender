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
const root = mkdtempSync(join(tmpdir(), "blood-blender-modelling-mcp-"));
const client = new Client({ name: "blood-blender-modelling-test", version: "1.0.0" }, { capabilities: {} });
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
  await call("scene_create", { objects: [
    { name: "solid", kind: "cube" },
    { name: "smooth", kind: "sphere", segments: 12, rings: 6 },
    { name: "dec", kind: "sphere", segments: 16, rings: 8 },
    { name: "cut", kind: "cube" },
    { name: "loop", kind: "cube" },
  ] });
  await call("scene_add", { kind: "curve", name: "curve", points: "0,0,0;1,0,0;1,1,0", radius: 0.1, segments: 8, pos: "-3,0,0" });
  await call("scene_add", { kind: "text", name: "text", text: "Blood 42", size: 1, depth: 0.1, pos: "0,2,0" });
  await call("scene_add", { kind: "metaball", name: "meta", balls: "0,0,0,1;0.75,0,0,1", segments: 16, rings: 8, resolution: 20, pos: "3,0,0" });
  for (const [target, op, extra] of [
    ["solid", "solidify", { thickness: 0.1 }],
    ["smooth", "subsurface", { levels: 1 }],
    ["dec", "decimate", { ratio: 0.5 }],
    ["cut", "knife", { pos: "0,0,0", normal: [0, 1, 0] }],
    ["loop", "loopcut", { axis: "x", offset: 0.5 }],
  ]) {
    await call("scene_op", { target, op, ...extra });
  }
  const stored = JSON.parse(readFileSync(join(root, "scene.json"), "utf8"));
  assert.equal(stored.nodes.length, 8);
  assert.equal(stored.nodes.find((node) => node.name === "curve").mesh.triangles.length, 48);
  assert.ok(stored.nodes.find((node) => node.name === "text").mesh.triangles.length > 0);
  assert.equal(stored.nodes.find((node) => node.name === "meta").mesh.triangles.length, 224);
  assert.ok(stored.nodes.find((node) => node.name === "dec").mesh.triangles.length < 224);
  const request = { out: "modelling.png", view: "iso", width: 96, height: 96, ssaa: 1, shadows: false };
  await call("scene_render", request);
  const first = readFileSync(join(root, "modelling.png"));
  await call("scene_render", request);
  assert.ok(first.equals(readFileSync(join(root, "modelling.png"))));
  console.log(JSON.stringify({
    ok: true,
    primitives: ["curve", "text", "metaball"],
    operations: ["solidify", "subsurface", "decimate", "knife", "loopcut"],
    deterministic: true,
    sha256: createHash("sha256").update(first).digest("hex"),
  }, null, 2));
} finally {
  await client.close();
  rmSync(root, { recursive: true, force: true });
}
