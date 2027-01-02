import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const binary = process.env.BLOOD_BLENDER_BIN;
if (!binary) throw new Error("Set BLOOD_BLENDER_BIN to a built blood-blender binary");
const here = dirname(fileURLToPath(import.meta.url));
const appDir = dirname(here);
const root = mkdtempSync(join(tmpdir(), "blood-blender-studio-test-"));
const sceneDir = join(root, "scene");

function kernel(args) {
  const result = spawnSync(binary, [...args, "--dir", sceneDir, "--json"], { encoding: "utf8" });
  assert.equal(result.status, 0, `${args.join(" ")}: ${result.stdout}\n${result.stderr}`);
  return JSON.parse(result.stdout.trim().split("\n").at(-1));
}

kernel(["new"]);
kernel(["add", "cube", "--name", "box", "--size", "2"]);
kernel(["add", "cube", "--name", "overlap", "--size", "2"]);
kernel(["keyframe", "set", "box", "0", "--pos=0,0,0"]);
kernel(["keyframe", "set", "box", "10", "--pos=10,0,0", "--easing", "smoothstep"]);

const sceneFile = join(sceneDir, "scene.json");
const historyFile = join(sceneDir, ".history.json");
const client = new Client({ name: "blood-blender-studio-test", version: "1.0.0" }, { capabilities: {} });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["server.mjs"],
  cwd: appDir,
  env: { ...process.env, BLOOD_BLENDER_BIN: binary, BLOOD_BLENDER_DIR: sceneDir },
  stderr: "pipe",
});
transport.stderr?.on("data", (chunk) => process.stderr.write(chunk));

try {
  await client.connect(transport);
  const sceneBefore = readFileSync(sceneFile);
  const historyBefore = readFileSync(historyFile);

  const initial = await client.callTool({
    name: "app_get_state",
    arguments: { dir: sceneDir, view: "iso", size: 64 },
  });
  const state = initial.structuredContent;
  assert.equal(initial.isError, false);
  assert.equal(state.tracks.length, 1);
  assert.equal(state.tracks[0].node, "box");
  assert.equal(state.frameMin, 0);
  assert.equal(state.frameMax, 10);
  assert.ok(state.warnings.some((warning) => warning.kind === "overlap"));
  assert.ok(state.previewDataUrl.startsWith("data:image/png;base64,"));
  assert.ok(sceneBefore.equals(readFileSync(sceneFile)));
  assert.ok(historyBefore.equals(readFileSync(historyFile)));

  const previewArgs = { dir: sceneDir, view: "iso", size: 64, frame: 5 };
  const first = await client.callTool({ name: "app_preview_frame", arguments: previewArgs });
  const second = await client.callTool({ name: "app_preview_frame", arguments: previewArgs });
  assert.equal(first.isError, false);
  assert.equal(first.structuredContent.frame, 5);
  assert.equal(first.structuredContent.previewDataUrl, second.structuredContent.previewDataUrl);
  assert.ok(sceneBefore.equals(readFileSync(sceneFile)));
  assert.ok(historyBefore.equals(readFileSync(historyFile)));

  const badMaterial = await client.callTool({
    name: "app_update_material",
    arguments: { dir: sceneDir, target: "ghost", color: "#ff0000" },
  });
  assert.equal(badMaterial.isError, true);
  assert.equal(badMaterial.structuredContent.actionError.code, "not_found");

  const goodMaterial = await client.callTool({
    name: "app_update_material",
    arguments: {
      dir: sceneDir,
      target: "box",
      color: "#ff0000",
      metallic: 0.7,
      roughness: 0.3,
      emission: 0.1,
    },
  });
  assert.equal(goodMaterial.isError, false);
  assert.equal(goodMaterial.structuredContent.actionError, null);

  const badLight = await client.callTool({
    name: "app_update_light",
    arguments: { dir: sceneDir, direction: [0, 0, 0] },
  });
  assert.equal(badLight.isError, true);
  assert.equal(badLight.structuredContent.actionError.code, "invalid_params");

  const goodLight = await client.callTool({
    name: "app_update_light",
    arguments: { dir: sceneDir, direction: [0, -1, 0], intensity: 1.5, shadows: false },
  });
  assert.equal(goodLight.isError, false);
  assert.equal(goodLight.structuredContent.actionError, null);
  assert.equal(goodLight.structuredContent.light.intensity, 1.5);
  assert.equal(goodLight.structuredContent.light.shadows, false);

  console.log(JSON.stringify({
    ok: true,
    tracks: state.tracks.length,
    warnings: state.warnings.length,
    deterministicFrame: first.structuredContent.frame,
    previewUnchangedScene: true,
    materialError: badMaterial.structuredContent.actionError.code,
    lightError: badLight.structuredContent.actionError.code,
  }, null, 2));
} finally {
  await client.close();
  rmSync(root, { recursive: true, force: true });
}
