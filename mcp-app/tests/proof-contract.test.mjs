import test from "node:test";
import assert from "node:assert/strict";
import {
  assertCleanError,
  compareArtifactMaps,
  parseBloodTestSummary,
  parseNodeTestSummary,
  sha256,
} from "../../proof/lib.mjs";

test("proof parsers read actual Blood and Node test counts", () => {
  const blood = parseBloodTestSummary("ok listed=0 picked=267 executed=267 passed=267 failed=0\nok listed=0 picked=268 executed=75 passed=268 failed=0\n");
  assert.deepEqual(blood, { listed: 0, picked: 268, executed: 75, passed: 268, failed: 0 });
  const node = parseNodeTestSummary("# tests 14\n# pass 14\n# fail 0\n");
  assert.deepEqual(node, { tests: 14, passed: 14, failed: 0 });
  assert.throws(() => parseBloodTestSummary("no summary"), /could not parse Blood/);
  assert.throws(() => parseNodeTestSummary("no summary"), /could not parse Node/);
});

test("artifact comparison accepts identical bytes and names mismatching artifacts", () => {
  const a = new Map([["scene.json", Buffer.from("same")], ["frame.png", Buffer.from([1, 2, 3])]]);
  const b = new Map([["frame.png", Buffer.from([1, 2, 3])], ["scene.json", Buffer.from("same")]]);
  assert.deepEqual(compareArtifactMaps(a, b, "demo"), { comparisons: 2, mismatches: 0 });
  const different = new Map(b);
  different.set("frame.png", Buffer.from([9]));
  assert.throws(
    () => compareArtifactMaps(a, different, "demo"),
    (error) => error.message.includes("frame.png") && error.message.includes(sha256(a.get("frame.png"))) && error.message.includes(sha256(different.get("frame.png"))),
  );
  const missing = new Map(b);
  missing.delete("scene.json");
  assert.throws(() => compareArtifactMaps(a, missing, "demo"), /scene\.json.*missing/);
});

test("clean error validation handles envelope and JSON-RPC failures", () => {
  assert.deepEqual(
    assertCleanError({ result: { ok: false, error: { code: "invalid_params", message: "bad transform" } } }, "invalid_params", "transform"),
    { code: "invalid_params", message: "bad transform" },
  );
  assert.deepEqual(
    assertCleanError({ error: { code: -32700, message: "parse error" } }, "-32700", "malformed"),
    { code: "-32700", message: "parse error" },
  );
  assert.throws(() => assertCleanError({ result: { ok: true } }, "invalid_params", "success"), /expected a clean JSON error/);
  assert.throws(() => assertCleanError({ result: { ok: false, error: { code: "io", message: "disk" } } }, "invalid_params", "wrong"), /expected error/);
});

test("SHA-256 helper is deterministic and content-sensitive", () => {
  assert.equal(sha256(Buffer.from("abc")), sha256(Buffer.from("abc")));
  assert.notEqual(sha256(Buffer.from("abc")), sha256(Buffer.from("abd")));
  assert.match(sha256(Buffer.from("abc")), /^[0-9a-f]{64}$/);
});
