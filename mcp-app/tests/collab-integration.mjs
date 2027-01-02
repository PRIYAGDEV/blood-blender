import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const binary = process.env.BLOOD_BLENDER_BIN;
if (!binary) throw new Error("Set BLOOD_BLENDER_BIN to a built blood-blender binary");
const appDir = dirname(dirname(fileURLToPath(import.meta.url)));
const temporary = mkdtempSync(join(tmpdir(), "blood-blender-collab-mcp-"));
const roots = [join(temporary, "a"), join(temporary, "b")];
for (const root of roots) {
  mkdirSync(join(root, "alice"), { recursive: true });
  mkdirSync(join(root, "bob"), { recursive: true });
}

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

async function collab(active, dir, data) {
  const historyPath = join(dir, ".history.json");
  const before = readFileSync(historyPath);
  const response = await call(active, "scene_collab", { data }, dir);
  assert.ok(before.equals(readFileSync(historyPath)), "collaboration mutated history");
  return response;
}

async function workflow(active, root) {
  const alice = join(root, "alice");
  const bob = join(root, "bob");
  await call(active, "scene_create", { objects: [{ name: "cube", kind: "cube", color: "#ff6038" }] }, alice);
  await collab(active, alice, { action: "publish", shared: "../shared", author: "alice", operation: "op-001", base_revision: 0 });
  await call(active, "scene_new", {}, bob);
  await collab(active, bob, { action: "sync", shared: "../shared", author: "bob" });
  assert.ok(readFileSync(join(alice, "scene.json")).equals(readFileSync(join(bob, "scene.json"))));
  const stateBeforeStale = readFileSync(join(root, "shared", "state.json"));
  const stale = await raw(active, "scene_collab", { data: { action: "publish", shared: "../shared", author: "bob", operation: "stale", base_revision: 0 } }, bob);
  assert.equal(stale.envelope.ok, false);
  assert.equal(stale.envelope.error.code, "conflict");
  assert.ok(stateBeforeStale.equals(readFileSync(join(root, "shared", "state.json"))));
  await call(active, "scene_add", { kind: "sphere", name: "local", color: "#44aaff" }, bob);
  const bobBeforeConflict = readFileSync(join(bob, "scene.json"));
  await collab(active, alice, { action: "publish", shared: "../shared", author: "alice", operation: "op-002", base_revision: 1 });
  const conflict = await raw(active, "scene_collab", { data: { action: "sync", shared: "../shared", author: "bob" } }, bob);
  assert.equal(conflict.envelope.ok, false);
  assert.equal(conflict.envelope.error.code, "conflict");
  assert.ok(bobBeforeConflict.equals(readFileSync(join(bob, "scene.json"))));
  const conflictDir = join(bob, ".collab", "conflicts");
  const conflictFiles = readdirSync(conflictDir);
  assert.equal(conflictFiles.length, 1);
  const report = JSON.parse(readFileSync(join(conflictDir, conflictFiles[0]), "utf8"));
  assert.equal(report.local_revision, 1);
  assert.equal(report.shared_revision, 2);
  assert.ok(report.local_scene && report.shared_scene);
  await collab(active, bob, { action: "publish", shared: "../shared", author: "bob", operation: "op-003", base_revision: 2 });
  await collab(active, alice, { action: "sync", shared: "../shared", author: "alice" });
  assert.ok(readFileSync(join(alice, "scene.json")).equals(readFileSync(join(bob, "scene.json"))));
  const status = await collab(active, alice, { action: "status", shared: "../shared" });
  assert.equal(status.data.dirty, false);
  assert.equal(status.data.conflict, false);
  assert.equal(status.data.local_revision, 3);
  assert.equal(status.data.shared_revision, 3);
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const a = makeClient("blood-blender-collab-test-a", roots[0]);
const b = makeClient("blood-blender-collab-test-b", roots[1]);

try {
  await a.client.connect(a.transport);
  await b.client.connect(b.transport);
  await workflow(a, roots[0]);
  await workflow(b, roots[1]);
  const files = ["shared/state.json", "alice/scene.json", "bob/scene.json", "alice/.collab.json", "bob/.collab.json"];
  for (const file of files) {
    assert.ok(readFileSync(join(roots[0], file)).equals(readFileSync(join(roots[1], file))), `${file} differs across independent workflows`);
  }
  const conflictA = readdirSync(join(roots[0], "bob", ".collab", "conflicts"))[0];
  const conflictB = readdirSync(join(roots[1], "bob", ".collab", "conflicts"))[0];
  assert.equal(conflictA, conflictB);
  const reportA = readFileSync(join(roots[0], "bob", ".collab", "conflicts", conflictA));
  const reportB = readFileSync(join(roots[1], "bob", ".collab", "conflicts", conflictB));
  assert.ok(reportA.equals(reportB), "conflict report differs across independent workflows");
  const state = readFileSync(join(roots[0], "shared", "state.json"));
  const scene = readFileSync(join(roots[0], "alice", "scene.json"));
  const repeat = await collab(a, join(roots[0], "alice"), { action: "sync", shared: "../shared", author: "alice" });
  assert.equal(repeat.data.reason, "already_current");
  assert.ok(state.equals(readFileSync(join(roots[0], "shared", "state.json"))));
  assert.ok(scene.equals(readFileSync(join(roots[0], "alice", "scene.json"))));
  console.log(JSON.stringify({
    ok: true,
    deterministic: true,
    independentWorkflows: 2,
    revision: 3,
    staleConflict: true,
    dirtyConflictPreserved: true,
    resolved: true,
    historyUnchanged: true,
    stateSha256: sha256(state),
    sceneSha256: sha256(scene),
    conflictSha256: sha256(reportA),
  }, null, 2));
} finally {
  await a.client.close();
  await b.client.close();
  rmSync(temporary, { recursive: true, force: true });
}
