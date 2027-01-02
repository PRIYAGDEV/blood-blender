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
const temporary = mkdtempSync(join(tmpdir(), "blood-blender-shader-graph-mcp-"));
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

const pbrGraph = {
  target: "pbr",
  resolution: 8,
  output: "out",
  nodes: [
    { id: "uv", op: "texcoord", inputs: {} },
    { id: "tex", op: "texture", inputs: { kind: "gradient", scale: 2, color_a: "#102030", color_b: "#40a0ff" } },
    { id: "noise", op: "noise", inputs: { scale: 3, seed: 42 } },
    { id: "mix", op: "mix", inputs: { factor: 0.35 } },
    { id: "channel", op: "texture", inputs: { kind: "gradient", scale: 1, color_a: "#000000", color_b: "#ffffff" } },
    { id: "emission", op: "value", inputs: { value: 0.65 } },
    { id: "alpha", op: "value", inputs: { value: 1 } },
    { id: "transmission", op: "value", inputs: { value: 0 } },
    { id: "out", op: "principled", inputs: { ior: 1.6, thickness: 0.8 } },
  ],
  edges: [
    { from: "uv", to: "tex", input: "vector" },
    { from: "uv", to: "channel", input: "vector" },
    { from: "tex", to: "mix", input: "a" },
    { from: "noise", to: "mix", input: "b" },
    { from: "mix", to: "out", input: "base_color" },
    { from: "channel", to: "out", input: "metallic" },
    { from: "channel", to: "out", input: "roughness" },
    { from: "emission", to: "out", input: "emission" },
    { from: "alpha", to: "out", input: "alpha" },
    { from: "transmission", to: "out", input: "transmission" },
  ],
};

const fresnelGraph = {
  target: "fresnel",
  resolution: 8,
  output: "out",
  nodes: [
    { id: "fresnel", op: "fresnel", inputs: { base_color: "#203040", color: "#ffd090", ior: 1.5, strength: 0.85 } },
    { id: "out", op: "principled", inputs: { roughness: 0.35 } },
  ],
  edges: [{ from: "fresnel", to: "out", input: "base_color" }],
};

async function workflow(active, dir) {
  await call(active, "scene_create", {
    objects: [
      { name: "pbr", kind: "cube", pos: [-1.5, 0, 0], color: "#808080" },
      { name: "fresnel", kind: "sphere", pos: [1.5, 0, 0], segments: 24, rings: 12, color: "#808080" },
    ],
  }, dir);
  const baselineRequest = { out: "baseline.png", width: 96, height: 96, ssaa: 1, shadows: false };
  await call(active, "scene_render", baselineRequest, dir);
  await call(active, "scene_wave", { feature: "shader", action: "set", name: "pbr", data: pbrGraph }, dir);
  await call(active, "scene_wave", { feature: "shader", action: "set", name: "fresnel", data: fresnelGraph }, dir);
  const storedText = readFileSync(join(dir, "scene.json"), "utf8");
  const stored = JSON.parse(storedText);
  assert.ok(storedText.includes("fresnel_ior"));
  assert.ok(!storedText.includes("metallic_asset"));
  assert.equal(stored.extensions.filter((extension) => extension.feature === "shader").length, 2);
  const rasterRequest = { out: "shader.png", width: 96, height: 96, ssaa: 1, shadows: false };
  await call(active, "scene_render", rasterRequest, dir);
  const raster = readFileSync(join(dir, "shader.png"));
  await call(active, "scene_render", rasterRequest, dir);
  assert.ok(raster.equals(readFileSync(join(dir, "shader.png"))));
  assert.ok(!raster.equals(readFileSync(join(dir, "baseline.png"))));
  const pathRequest = {
    out: "shader-path.png", width: 96, height: 96, ssaa: 1, shadows: false,
    path_tracing: true, path_samples: 2, path_seed: 7, path_bounces: 3, denoise: true,
  };
  await call(active, "scene_render", pathRequest, dir);
  const path = readFileSync(join(dir, "shader-path.png"));
  await call(active, "scene_render", pathRequest, dir);
  assert.ok(path.equals(readFileSync(join(dir, "shader-path.png"))));
  await call(active, "scene_export", { out: "shader.obj", format: "obj" }, dir);
  const sceneBefore = readFileSync(join(dir, "scene.json"));
  const historyBefore = readFileSync(join(dir, ".history.json"));
  const excessive = await raw(active, "scene_wave", {
    feature: "shader", action: "set", name: "bad",
    data: {
      target: "pbr", output: "out", resolution: 4,
      nodes: [{ id: "v", op: "value", inputs: { value: 2 } }, { id: "out", op: "principled", inputs: {} }],
      edges: [{ from: "v", to: "out", input: "metallic" }],
    },
  }, dir);
  assert.equal(excessive.envelope.ok, false);
  assert.match(excessive.envelope.error.message, /metallic/);
  assert.ok(sceneBefore.equals(readFileSync(join(dir, "scene.json"))));
  assert.ok(historyBefore.equals(readFileSync(join(dir, ".history.json"))));
  const indirect = await raw(active, "scene_wave", {
    feature: "shader", action: "set", name: "bad",
    data: {
      target: "pbr", output: "out",
      nodes: [
        { id: "f", op: "fresnel", inputs: {} }, { id: "a", op: "rgb", inputs: {} },
        { id: "b", op: "rgb", inputs: {} }, { id: "mix", op: "mix", inputs: {} },
        { id: "out", op: "principled", inputs: {} },
      ],
      edges: [
        { from: "f", to: "mix", input: "factor" }, { from: "a", to: "mix", input: "a" },
        { from: "b", to: "mix", input: "b" }, { from: "mix", to: "out", input: "base_color" },
      ],
    },
  }, dir);
  assert.equal(indirect.envelope.ok, false);
  assert.match(indirect.envelope.error.message, /direct/);
  assert.ok(sceneBefore.equals(readFileSync(join(dir, "scene.json"))));
  assert.ok(historyBefore.equals(readFileSync(join(dir, ".history.json"))));
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const a = makeClient("blood-blender-shader-graph-test-a", roots[0]);
const b = makeClient("blood-blender-shader-graph-test-b", roots[1]);
try {
  await a.client.connect(a.transport);
  await b.client.connect(b.transport);
  await workflow(a, roots[0]);
  await workflow(b, roots[1]);
  const files = ["scene.json", ".history.json", "shader.obj", "baseline.png", "shader.png", "shader-path.png"];
  const artifacts = files.map((file) => readFileSync(join(roots[0], file)));
  for (let i = 0; i < files.length; i++) {
    assert.ok(artifacts[i].equals(readFileSync(join(roots[1], files[i]))), `${files[i]} differs across workflows`);
  }
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    independentWorkflows: 2,
    proceduralTextures: ["gradient", "noise"],
    linkedChannels: ["metallic", "roughness", "emission", "alpha", "transmission"],
    fresnel: "view-dependent-schlick",
    repeatRasterEqual: true,
    repeatPathEqual: true,
    atomicErrors: ["channel_range", "indirect_fresnel"],
    sceneSha256: sha256(artifacts[0]),
    objSha256: sha256(artifacts[2]),
    rasterSha256: sha256(artifacts[4]),
    pathSha256: sha256(artifacts[5]),
  }, null, 2));
} finally {
  await a.client.close();
  await b.client.close();
  rmSync(temporary, { recursive: true, force: true });
}
