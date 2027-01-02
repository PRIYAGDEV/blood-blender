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
const root = mkdtempSync(join(tmpdir(), "blood-blender-bloom-mcp-"));
const client = new Client({ name: "blood-blender-bloom-test", version: "1.0.0" }, { capabilities: {} });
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
    settings: { bloom_threshold: 0.4, bloom_radius: 3, bloom_intensity: 1.5 },
    materials: [{ name: "glow", base_color: "#ffffff", emission: 4 }],
    objects: [{ name: "glow", kind: "sphere", material: "glow" }],
  });
  const request = { out: "bloom.png", width: 64, height: 64, ssaa: 1 };
  const firstResponse = await call("scene_render", request);
  assert.equal(firstResponse.data.quality.bloom_intensity, 1.5);
  const first = readFileSync(join(root, "bloom.png"));
  await call("scene_render", request);
  const second = readFileSync(join(root, "bloom.png"));
  assert.ok(first.equals(second));
  await call("scene_render", { ...request, out: "plain.png", bloom_intensity: 0 });
  assert.ok(!first.equals(readFileSync(join(root, "plain.png"))));
  const frameRequest = { frame: 0, out: "frame.png", width: 64, height: 64, ssaa: 1, bloom_threshold: 0.4, bloom_radius: 3, bloom_intensity: 1.5 };
  const frameResponse = await call("scene_render_frame", frameRequest);
  assert.equal(frameResponse.data.quality.bloom_intensity, 1.5);
  const frame = readFileSync(join(root, "frame.png"));
  await call("scene_render_frame", frameRequest);
  assert.ok(frame.equals(readFileSync(join(root, "frame.png"))));
  console.log(JSON.stringify({
    ok: true,
    storedBloom: firstResponse.data.quality.bloom_intensity,
    deterministic: true,
    frameBloom: true,
    sha256: createHash("sha256").update(first).digest("hex"),
  }, null, 2));
} finally {
  await client.close();
  rmSync(root, { recursive: true, force: true });
}
