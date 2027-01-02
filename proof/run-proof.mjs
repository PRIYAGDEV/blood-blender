#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectWarnings } from "../mcp-app/src/studio.mjs";
import {
  artifactMap,
  assertCleanError,
  compareArtifactMaps,
  parseBloodTestSummary,
  parseNodeTestSummary,
  responseError,
  sha256,
} from "./lib.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const binaryFlag = args.indexOf("--binary");
const binaryValue = binaryFlag >= 0 ? args[binaryFlag + 1] : process.env.BLOOD_BLENDER_BIN;
const candidates = [
  binaryValue,
  join(repoRoot, "blender.exe"),
  join(repoRoot, "blender"),
].filter(Boolean);
const binary = candidates
  .map((candidate) => isAbsolute(candidate) ? candidate : resolve(repoRoot, candidate))
  .find((candidate) => existsSync(candidate));
if (!binary) {
  throw new Error("proof binary not found; pass --binary /path/to/blender or set BLOOD_BLENDER_BIN");
}

const runRoot = join(repoRoot, "proof", ".proof-run");
rmSync(runRoot, { recursive: true, force: true });
mkdirSync(runRoot, { recursive: true });
const maxBuffer = 64 * 1024 * 1024;

function execute(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: options.cwd || repoRoot,
    env: { ...process.env, NO_COLOR: "1", ...(options.env || {}) },
    input: options.input,
    encoding: "utf8",
    maxBuffer,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} ${commandArgs.join(" ")} failed (${result.status})\n${result.stdout}\n${result.stderr}`);
  }
  return result.stdout;
}

function parseSingleJson(stdout, label) {
  const lines = stdout.trim().split("\n").filter((line) => line.trim());
  assert.equal(lines.length, 1, `${label}: expected one JSON response, got ${lines.length}`);
  return JSON.parse(lines[0]);
}

function makeRpc(dir) {
  let nextId = 1;
  return (method, params = {}, raw = null) => {
    const line = raw || JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params });
    const stdout = execute(binary, ["serve", "--dir", dir], { cwd: dir, input: `${line}\n` });
    return parseSingleJson(stdout, method);
  };
}

function okData(response, label) {
  const error = responseError(response);
  if (error) throw new Error(`${label}: ${error.code}: ${error.message}`);
  if (response.result?.ok === true) return response.result.data;
  if (response.ok === true) return response.data;
  throw new Error(`${label}: missing successful JSON envelope`);
}

function rpcOk(rpc, method, params = {}) {
  return okData(rpc(method, params), method);
}

function cliOk(dir, cliArgs) {
  const stdout = execute(binary, [...cliArgs, "--dir", dir, "--json"], { cwd: dir });
  return okData(parseSingleJson(stdout, cliArgs.join(" ")), cliArgs.join(" "));
}

function fullWorkflow(root) {
  const dir = join(root, "scene");
  mkdirSync(dir, { recursive: true });
  const rpc = makeRpc(dir);
  rpcOk(rpc, "create_scene", {
    materials: [
      { name: "red", base_color: "#cc3333", metallic: 0.1, roughness: 0.35, emission: 0.02 },
      { name: "metal", base_color: "#66aaff", metallic: 0.85, roughness: 0.2, emission: 0.0 },
      { name: "ground", base_color: "#334455", metallic: 0.0, roughness: 0.8, emission: 0.0 },
    ],
    lights: [
      { name: "sun", kind: "directional", direction: [-0.5, -1, -0.25], energy: 1.6, color: "#fff2df", shadows: true },
    ],
    camera: { pos: [7, 5, 7], target: [0, 1, 0], fov_deg: 45 },
    objects: [
      { name: "left", kind: "cube", size: 2, pos: [0, 1, 0], material: "red" },
      { name: "right", kind: "cube", size: 2, pos: [3, 2, 0], material: "metal" },
      { name: "ground", kind: "plane", size: 12, pos: [0, 0, 0], material: "ground" },
    ],
  });
  rpcOk(rpc, "scene_patch", {
    objects: [
      { name: "right", pos: [1, 2, 0] },
      { name: "accent", kind: "cone", radius: 0.8, height: 2, pos: [4, 1, 0], material: "metal" },
    ],
  });
  rpcOk(rpc, "auto_layout", { mode: "align", objects: ["left", "right"], axis: "y", align: "min", at: 1 });
  rpcOk(rpc, "op", { target: "left", op: "boolean", mode: "union", with: "right", resolution: 8 });
  rpcOk(rpc, "scene_patch", { remove_objects: ["right"] });
  rpcOk(rpc, "keyframe_set", {
    node: "left",
    frame: 0,
    transform: { pos: [0, 1, 0], rot: [0, 0, 0], scale: [1, 1, 1] },
  });
  rpcOk(rpc, "keyframe_set", {
    node: "left",
    frame: 12,
    transform: { pos: [2, 1, 0], rot: [0, 45, 0], scale: [1, 1, 1] },
    easing: "smoothstep",
    loop_mode: "pingpong",
  });
  rpcOk(rpc, "render_frame", {
    frame: 6,
    view: "iso",
    out: join(dir, "renders", "frame-06.png"),
    width: 128,
    height: 128,
    ssaa: 1,
    shadows: true,
  });
  for (const format of ["obj", "gltf", "ply", "stl"]) {
    rpcOk(rpc, "export", { out: join(dir, "exports", `scene.${format}`), format });
  }
  const objPath = join(dir, "exports", "scene.obj");
  rpcOk(rpc, "import", { path: objPath, name: "reimported" });
  rpcOk(rpc, "export", { out: join(dir, "exports", "roundtrip.obj"), format: "obj" });
  rpcOk(rpc, "snapshot", { name: "proof-base" });
  const sceneFile = join(dir, "scene.json");
  const atSnapshot = readFileSync(sceneFile);
  rpcOk(rpc, "scene_patch", { remove_objects: ["reimported"] });
  rpcOk(rpc, "rollback", { name: "proof-base" });
  rpcOk(rpc, "undo", {});
  rpcOk(rpc, "redo", {});
  assert.ok(atSnapshot.equals(readFileSync(sceneFile)), "snapshot/rollback/undo/redo did not restore exact scene bytes");
  const track = rpcOk(rpc, "keyframe_list", { node: "left" });
  assert.equal(track.keyframes.length, 2, "animation track did not survive snapshot/history round-trip");
  const inspect = rpcOk(rpc, "inspect", {});
  rpcOk(rpc, "render_frame", {
    frame: 6,
    view: "iso",
    out: join(dir, "renders", "final.png"),
    width: 128,
    height: 128,
    ssaa: 1,
    shadows: true,
  });
  return {
    metrics: [{ scenario: "full-workflow", objects: inspect.node_count, triangles: inspect.total_tris }],
    summary: { inspect, trackFrames: track.keyframes.map((key) => key.frame), exactHistoryRestore: true },
    artifacts: artifactMap(root),
  };
}

function errorContract(root) {
  const dir = join(root, "scene");
  mkdirSync(dir, { recursive: true });
  const rpc = makeRpc(dir);
  rpcOk(rpc, "create_scene", {
    max_tris: 64,
    materials: [{ name: "red", base_color: "#ff0000" }],
    lights: [{ name: "sun", kind: "directional", direction: [0, -1, 0], energy: 1 }],
    objects: [{ name: "box", kind: "cube", size: 2, material: "red" }],
  });
  rpcOk(rpc, "render", { view: "iso", out: join(dir, "baseline.png"), width: 64, height: 64, ssaa: 1 });
  rpcOk(rpc, "export", { out: join(dir, "baseline.obj"), format: "obj" });
  const inspect = rpcOk(rpc, "inspect", {});
  const sceneFile = join(dir, "scene.json");
  const historyFile = join(dir, ".history.json");
  const baselineScene = readFileSync(sceneFile);
  const baselineHistory = readFileSync(historyFile);
  const cases = [
    { name: "duplicate-name", method: "add", params: { kind: "cube", name: "box" }, code: "duplicate_name" },
    { name: "unknown-material", method: "scene_patch", params: { objects: [{ name: "box", material: "missing" }] }, code: "invalid_params" },
    { name: "unknown-light-kind", method: "create_scene", params: { lights: [{ name: "bad", kind: "laser" }], objects: [] }, code: "invalid_params" },
    { name: "bad-transform", method: "op", params: { target: "box", op: "transform", pos: "1,nope,3" }, code: "invalid_params" },
    { name: "over-budget", method: "add", params: { kind: "sphere", name: "dense", segments: 64, rings: 32 }, code: "budget_exceeded" },
    { name: "parent-cycle", method: "scene_patch", params: { objects: [{ name: "box", parent: "box" }] }, code: "invalid_scene" },
    { name: "malformed-json", raw: "{not json", code: "-32700" },
  ];
  const results = [];
  for (const testCase of cases) {
    const response = testCase.raw
      ? rpc("malformed", {}, testCase.raw)
      : rpc(testCase.method, testCase.params);
    const error = assertCleanError(response, testCase.code, testCase.name);
    assert.ok(baselineScene.equals(readFileSync(sceneFile)), `${testCase.name}: scene.json changed`);
    assert.ok(baselineHistory.equals(readFileSync(historyFile)), `${testCase.name}: history changed`);
    results.push({ name: testCase.name, expected: String(testCase.code), actual: error.code, unchanged: true });
  }
  return {
    metrics: [{ scenario: "error-contract", objects: inspect.node_count, triangles: inspect.total_tris }],
    summary: { errors: results },
    artifacts: artifactMap(root),
  };
}

const nonManifoldObj = `v 0 0 0
v 1 0 0
v 0 1 0
v 0 -1 0
v 0 0 1
f 1 2 3
f 1 2 4
f 1 2 5
`;

function inspectWarningProof(root) {
  const validDir = join(root, "valid");
  mkdirSync(validDir, { recursive: true });
  const rpc = makeRpc(validDir);
  rpcOk(rpc, "create_scene", {
    objects: [
      { name: "a", kind: "cube", size: 2, pos: [0, 0, 0] },
      { name: "b", kind: "cube", size: 2, pos: [0.5, 0, 0] },
    ],
  });
  const fixture = join(validDir, "nonmanifold.obj");
  writeFileSync(fixture, nonManifoldObj);
  rpcOk(rpc, "import", { path: fixture, name: "nonmanifold" });
  rpcOk(rpc, "render", { view: "iso", out: join(validDir, "warnings.png"), width: 64, height: 64, ssaa: 1 });
  rpcOk(rpc, "export", { out: join(validDir, "warnings.obj"), format: "obj" });
  const validInspect = cliOk(validDir, ["inspect"]);
  const validWarnings = inspectWarnings(validInspect);
  assert.ok(validInspect.overlaps.some((pair) => pair.a === "a" && pair.b === "b"), "known overlap was not reported");
  const nonManifold = validInspect.nodes.find((node) => node.name === "nonmanifold");
  assert.ok(nonManifold.flags.non_manifold_edges > 0, "known non-manifold edge was not reported");
  assert.equal(nonManifold.flags.watertight, false);
  assert.equal(nonManifold.flags.manifold, false);
  assert.ok(validWarnings.some((warning) => warning.kind === "overlap"));
  assert.ok(validWarnings.some((warning) => warning.kind === "non-manifold-edge"));

  const cycleDir = join(root, "parent-cycle");
  mkdirSync(cycleDir, { recursive: true });
  const cycleRpc = makeRpc(cycleDir);
  rpcOk(cycleRpc, "create_scene", {
    objects: [
      { name: "a", kind: "cube", size: 2 },
      { name: "b", kind: "cube", size: 2 },
    ],
  });
  const cycleSceneFile = join(cycleDir, "scene.json");
  const cycleHistoryFile = join(cycleDir, ".history.json");
  const cycleDoc = JSON.parse(readFileSync(cycleSceneFile, "utf8"));
  cycleDoc.nodes[0].parent = "b";
  cycleDoc.nodes[1].parent = "a";
  writeFileSync(cycleSceneFile, JSON.stringify(cycleDoc));
  const cycleSceneBefore = readFileSync(cycleSceneFile);
  const cycleHistoryBefore = readFileSync(cycleHistoryFile);
  const cycleInspect = cliOk(cycleDir, ["inspect"]);
  const cycleWarnings = inspectWarnings(cycleInspect);
  assert.ok(cycleInspect.nodes.every((node) => node.world_aabb === null), "parent cycle did not invalidate world bounds");
  assert.equal(cycleWarnings.filter((warning) => warning.kind === "invalid-graph").length, 2);
  assert.ok(cycleSceneBefore.equals(readFileSync(cycleSceneFile)), "inspect mutated parent-cycle scene");
  assert.ok(cycleHistoryBefore.equals(readFileSync(cycleHistoryFile)), "inspect mutated parent-cycle history");

  return {
    metrics: [
      { scenario: "inspect-warnings/valid", objects: validInspect.node_count, triangles: validInspect.total_tris },
      { scenario: "inspect-warnings/parent-cycle", objects: cycleInspect.node_count, triangles: cycleInspect.total_tris },
    ],
    summary: { validInspect, validWarnings, cycleInspect, cycleWarnings },
    artifacts: artifactMap(root),
  };
}

const scenarioDefs = [
  { name: "full-workflow", run: fullWorkflow },
  { name: "error-contract", run: errorContract },
  { name: "inspect-warnings", run: inspectWarningProof },
];

const scenarios = [];
const runLabels = ["run-a", "run-b"];
for (const definition of scenarioDefs) {
  const results = runLabels.map((label) => {
    const root = join(runRoot, label, definition.name);
    mkdirSync(root, { recursive: true });
    return definition.run(root);
  });
  const [resultA, resultB] = results;
  assert.deepEqual(resultA.summary, resultB.summary, `${definition.name}: logical results differ`);
  const comparison = compareArtifactMaps(resultA.artifacts, resultB.artifacts, definition.name);
  scenarios.push({ name: definition.name, ...resultA, ...comparison });
}

function runTestSuites() {
  const bloodOutput = execute("blood", ["test"], { cwd: repoRoot });
  const blood = parseBloodTestSummary(bloodOutput);
  assert.equal(blood.failed, 0, "Blood tests failed");
  assert.equal(blood.passed, blood.picked, "Blood test pass count differs from picked count");
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const nodeOutput = execute(npm, ["test"], { cwd: join(repoRoot, "mcp-app") });
  const node = parseNodeTestSummary(nodeOutput);
  assert.equal(node.failed, 0, "Node tests failed");
  assert.equal(node.passed, node.tests, "Node test pass count differs from test count");
  return { blood, node };
}

const testCounts = runTestSuites();
const errorResults = scenarios.find((scenario) => scenario.name === "error-contract").summary.errors;
const warningScenario = scenarios.find((scenario) => scenario.name === "inspect-warnings");
const warningCounts = new Map();
for (const warning of [...warningScenario.summary.validWarnings, ...warningScenario.summary.cycleWarnings]) {
  warningCounts.set(warning.kind, (warningCounts.get(warning.kind) || 0) + 1);
}
const comparisonCount = scenarios.reduce((total, scenario) => total + scenario.comparisons, 0);
const mismatchCount = scenarios.reduce((total, scenario) => total + scenario.mismatches, 0);
const metrics = scenarios.flatMap((scenario) => scenario.metrics.map((metric) => ({ ...metric, comparisons: scenario.comparisons })));

const lines = [
  "# blood-blender end-to-end proof",
  "",
  "This file is generated by `proof/run-proof.mjs` from the latest successful run.",
  "",
  "## Reproduce",
  "",
  "Prerequisites: Blood 0.0.28, Node.js, and the locked `mcp-app` dependencies are already installed. The proof uses only local processes and files; it does not use the network, clocks, or randomness.",
  "",
  "```sh",
  "blood build -o blender",
  "node proof/run-proof.mjs --binary ./blender",
  "```",
  "",
  "## Run summary",
  "",
  "| Metric | Measured value |",
  "|---|---:|",
  `| Scenario groups passed | ${scenarios.length} |`,
  `| Clean runs compared per scenario | ${runLabels.length} |`,
  `| Artifact comparisons | ${comparisonCount} |`,
  `| Error contracts passed | ${errorResults.length} |`,
  `| Blood tests | ${testCounts.blood.passed}/${testCounts.blood.picked} passed; ${testCounts.blood.failed} failed |`,
  `| Node tests | ${testCounts.node.passed}/${testCounts.node.tests} passed; ${testCounts.node.failed} failed |`,
  "",
  "## Scenarios",
  "",
  "| Scenario | Objects | Triangles | Artifact comparisons |",
  "|---|---:|---:|---:|",
];
for (const metric of metrics) {
  lines.push(`| ${metric.scenario} | ${metric.objects} | ${metric.triangles} | ${metric.comparisons} |`);
}
lines.push(
  "",
  "The full workflow covers `create_scene`, `scene_patch`, `auto_layout`, boolean union, keyframes, `render_frame`, OBJ/glTF/PLY/STL export, OBJ re-import, snapshot/rollback, and undo/redo. The parent-cycle warning uses a labeled invalid fixture because public mutation rejects cycles; the error table also proves that rejection.",
  "",
  "## Artifact SHA-256",
  "",
  "| Scenario | Artifact | SHA-256 |",
  "|---|---|---|",
);
for (const scenario of scenarios) {
  for (const [name, bytes] of [...scenario.artifacts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`| ${scenario.name} | ${name} | \`${sha256(bytes)}\` |`);
  }
}
lines.push(
  "",
  "## Error contracts",
  "",
  "| Case | Expected | Actual | Scene + history unchanged |",
  "|---|---|---|---|",
);
for (const result of errorResults) {
  lines.push(`| ${result.name} | ${result.expected} | ${result.actual} | ${result.unchanged} |`);
}
lines.push(
  "",
  "## Inspect warnings",
  "",
  "| Kind | Measured count |",
  "|---|---:|",
);
for (const [kind, count] of [...warningCounts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  lines.push(`| ${kind} | ${count} |`);
}
lines.push(
  "",
  "## Determinism and test counts",
  "",
  `| Clean runs per scenario | ${runLabels.length} |`,
  `| Artifact comparisons | ${comparisonCount} |`,
  `| Mismatches | ${mismatchCount} |`,
  "",
  "| Runner | Picked | Passed | Failed |",
  "|---|---:|---:|---:|",
  `| Blood | ${testCounts.blood.picked} | ${testCounts.blood.passed} | ${testCounts.blood.failed} |`,
  `| Node | ${testCounts.node.tests} | ${testCounts.node.passed} | ${testCounts.node.failed} |`,
  "",
);
writeFileSync(join(repoRoot, "PROOF.md"), lines.join("\n"));

console.log(JSON.stringify({
  ok: true,
  proof: "PROOF.md",
  scenarios: scenarios.map((scenario) => ({ name: scenario.name, comparisons: scenario.comparisons })),
  artifactComparisons: comparisonCount,
  errorContracts: errorResults.length,
  blood: testCounts.blood,
  node: testCounts.node,
}, null, 2));
