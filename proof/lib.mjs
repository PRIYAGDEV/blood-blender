import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function artifactMap(root) {
  const artifacts = new Map();
  const walk = (directory) => {
    const entries = readdirSync(directory, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else {
        const name = relative(root, path).split(sep).join("/");
        artifacts.set(name, readFileSync(path));
      }
    }
  };
  walk(root);
  return artifacts;
}

export function compareArtifactMaps(runA, runB, scenario) {
  const names = [...new Set([...runA.keys(), ...runB.keys()])].sort();
  for (const name of names) {
    const a = runA.get(name);
    const b = runB.get(name);
    if (!a || !b) {
      throw new Error(`[determinism] ${scenario}: artifact '${name}' is missing from ${a ? "run-b" : "run-a"}`);
    }
    const hashA = sha256(a);
    const hashB = sha256(b);
    if (hashA !== hashB) {
      throw new Error(`[determinism] ${scenario}: artifact '${name}' differs: run-a ${hashA} != run-b ${hashB}`);
    }
  }
  return { comparisons: names.length, mismatches: 0 };
}

export function parseBloodTestSummary(text) {
  const pattern = /ok listed=(\d+) picked=(\d+) executed=(\d+) passed=(\d+) failed=(\d+)/g;
  let match;
  let latest = null;
  while ((match = pattern.exec(text)) !== null) {
    latest = match;
  }
  if (!latest) throw new Error("could not parse Blood test counts");
  return {
    listed: Number(latest[1]),
    picked: Number(latest[2]),
    executed: Number(latest[3]),
    passed: Number(latest[4]),
    failed: Number(latest[5]),
  };
}

export function parseNodeTestSummary(text) {
  const tests = text.match(/^# tests (\d+)$/m);
  const passed = text.match(/^# pass (\d+)$/m);
  const failed = text.match(/^# fail (\d+)$/m);
  if (!tests || !passed || !failed) throw new Error("could not parse Node test counts");
  return { tests: Number(tests[1]), passed: Number(passed[1]), failed: Number(failed[1]) };
}

export function responseError(response) {
  if (!response || typeof response !== "object") {
    return { code: "invalid_response", message: "empty or non-object RPC response" };
  }
  if (response.error) {
    return {
      code: String(response.error.code ?? "unknown"),
      message: String(response.error.message ?? ""),
    };
  }
  if (response.result?.ok === false) {
    return {
      code: String(response.result.error?.code ?? "unknown"),
      message: String(response.result.error?.message ?? ""),
    };
  }
  return null;
}

export function assertCleanError(response, expectedCode, label) {
  const error = responseError(response);
  if (!error) throw new Error(`${label}: expected a clean JSON error, got success`);
  if (error.code !== String(expectedCode)) {
    throw new Error(`${label}: expected error '${expectedCode}', got '${error.code}' (${error.message})`);
  }
  if (!error.message.trim()) throw new Error(`${label}: error message is empty`);
  return error;
}
