import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const binary = process.env.BLOOD_BLENDER_BIN;
if (!binary) throw new Error("Set BLOOD_BLENDER_BIN to a built blood-blender binary");
const appDir = dirname(dirname(fileURLToPath(import.meta.url)));
const temporary = mkdtempSync(join(tmpdir(), "blood-blender-grease-mcp-"));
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

const data = {
  scene: true,
  start: 0,
  end: 2,
  width: 16,
  height: 16,
  strokes: [
    {
      name: "orbit",
      color: "#00e5ff",
      width: 1.5,
      easing: "smoothstep",
      keys: [
        { frame: 0, points: [[0.1, 0.5], [0.5, 0.1], [0.9, 0.5]] },
        { frame: 2, points: [[0.1, 0.5], [0.5, 0.9], [0.9, 0.5]] },
      ],
    },
    {
      name: "spark",
      color: "#ffcc00",
      width: 2,
      keys: [
        { frame: 0, points: [[0.5, 0.5], [0.5, 0.5]], opacity: 0 },
        { frame: 1, points: [[0.5, 0.5], [0.5, 0.5]], opacity: 1 },
        { frame: 2, points: [[0.5, 0.5], [0.5, 0.5]], opacity: 0 },
      ],
    },
  ],
};
const files = ["grease-000000.png", "grease-000001.png", "grease-000002.png", "grease.json"];

async function workflow(active, dir) {
  await call(active, "scene_create", { objects: [{ name: "cube", kind: "cube" }] }, dir);
  await call(active, "scene_grease_render", { data, out: "grease", ssaa: 1, shadows: false }, dir);
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const a = makeClient("blood-blender-grease-test-a", roots[0]);
const b = makeClient("blood-blender-grease-test-b", roots[1]);

try {
  await a.client.connect(a.transport);
  await b.client.connect(b.transport);
  await workflow(a, roots[0]);
  await workflow(b, roots[1]);
  const sceneA = readFileSync(join(roots[0], "scene.json"));
  const artifactsA = files.map((file) => readFileSync(join(roots[0], file)));
  const artifactsB = files.map((file) => readFileSync(join(roots[1], file)));
  for (let i = 0; i < files.length; i++) {
    assert.ok(artifactsA[i].equals(artifactsB[i]), `${files[i]} differs across independent workflows`);
  }
  assert.ok(!artifactsA[0].equals(artifactsA[1]), "animated grease frames are identical");
  await call(a, "scene_grease_render", { data, out: "grease", ssaa: 1, shadows: false }, roots[0]);
  for (let i = 0; i < files.length; i++) {
    assert.ok(artifactsA[i].equals(readFileSync(join(roots[0], files[i]))), `${files[i]} differs on repeat`);
  }
  assert.ok(sceneA.equals(readFileSync(join(roots[0], "scene.json"))), "grease render mutated scene");
  const manifest = JSON.parse(artifactsA[3].toString("utf8"));
  assert.equal(manifest.frame_count, 3);
  assert.deepEqual(manifest.strokes, ["orbit", "spark"]);
  assert.equal(manifest.frames[0].path, "grease-000000.png");
  const rejected = await raw(a, "scene_grease_render", {
    data: { width: 16, height: 16, strokes: [{ name: "bad", keys: [{ points: [[0, 0], [2, 1]] }] }] },
    out: "bad",
  }, roots[0]);
  assert.equal(rejected.envelope.ok, false);
  assert.equal(existsSync(join(roots[0], "bad-000000.png")), false);
  assert.equal(existsSync(join(roots[0], "bad.json")), false);
  assert.ok(sceneA.equals(readFileSync(join(roots[0], "scene.json"))));
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    independentWorkflows: 2,
    frames: 3,
    atomicError: true,
    sceneUnchanged: true,
    midFrameSha256: sha256(artifactsA[1]),
    manifestSha256: sha256(artifactsA[3]),
  }, null, 2));
} finally {
  await a.client.close();
  await b.client.close();
  rmSync(temporary, { recursive: true, force: true });
}
