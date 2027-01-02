import test from "node:test";
import assert from "node:assert/strict";
import {
  clampFrame,
  inspectWarnings,
  parseVec3Text,
  projectSelection,
  rpcError,
  timelineBounds,
} from "../src/studio.mjs";
import { loadAnimationTracks, renderRequest } from "../server-state.mjs";

const cleanFlags = {
  boundary_edges: 0,
  non_manifold_edges: 0,
  non_manifold_vertices: 0,
  watertight: true,
  oriented: true,
  manifold: true,
};

function node(name, x = 0, flags = cleanFlags) {
  return {
    name,
    world_aabb: { min: [x - 1, -1, -1], max: [x + 1, 1, 1] },
    aabb: { min: [-1, -1, -1], max: [1, 1, 1] },
    flags,
  };
}

test("timeline bounds ignore empty tracks and clamp scrub frames", () => {
  assert.deepEqual(timelineBounds([]), { min: 0, max: 0 });
  assert.deepEqual(timelineBounds([{ keyframes: [] }]), { min: 0, max: 0 });
  const tracks = [
    { keyframes: [{ frame: 12 }, { frame: 2 }] },
    { keyframes: [{ frame: 30 }, { frame: -4 }, { frame: 1.5 }] },
  ];
  assert.deepEqual(timelineBounds(tracks), { min: 2, max: 30 });
  assert.equal(clampFrame(-5, 2, 30), 2);
  assert.equal(clampFrame(12.4, 2, 30), 12);
  assert.equal(clampFrame(99, 2, 30), 30);
  assert.equal(clampFrame("bad", 2, 30), 2);
});

test("RPC errors preserve clean envelope codes and messages", () => {
  assert.deepEqual(
    rpcError({ ok: false, error: { code: "invalid_params", message: "bad easing" } }),
    { code: "invalid_params", message: "bad easing" },
  );
  assert.deepEqual(rpcError({ ok: false }, "fallback"), { code: "rpc", message: "fallback" });
  assert.deepEqual(rpcError(null, "missing"), { code: "invalid_response", message: "missing" });
  assert.equal(rpcError({ ok: true, error: null }), null);
});

test("inspect warnings surface existing overlaps topology and graph output", () => {
  assert.deepEqual(inspectWarnings({ nodes: [node("clean")], overlaps: [] }), []);
  const open = node("open", 0, {
    ...cleanFlags,
    boundary_edges: 4,
    watertight: false,
    manifold: false,
  });
  const broken = node("broken", 5, {
    ...cleanFlags,
    non_manifold_edges: 2,
    non_manifold_vertices: 1,
    oriented: false,
    watertight: false,
    manifold: false,
  });
  broken.world_aabb = null;
  const warnings = inspectWarnings({
    nodes: [open, broken],
    overlaps: [{ a: "open", b: "broken" }],
  });
  const kinds = warnings.map((warning) => warning.kind);
  assert.ok(kinds.includes("overlap"));
  assert.ok(kinds.includes("boundary"));
  assert.ok(kinds.includes("invalid-graph"));
  assert.ok(kinds.includes("non-manifold-edge"));
  assert.ok(kinds.includes("non-manifold-vertex"));
  assert.ok(kinds.includes("orientation"));
  assert.ok(warnings.every((warning) => warning.message.length > 0));
});

test("vector parsing and selection projection are deterministic", () => {
  assert.deepEqual(parseVec3Text("1, -2.5, 3"), [1, -2.5, 3]);
  assert.equal(parseVec3Text("1,2"), null);
  assert.equal(parseVec3Text("1,nope,3"), null);
  const scene = { nodes: [node("a", -4), node("b", 4)] };
  for (const view of ["iso", "front", "side", "top"]) {
    const first = projectSelection(scene, "b", view);
    const second = projectSelection(scene, "b", view);
    assert.deepEqual(first, second);
    assert.equal(first.visible, true);
    assert.ok(Number.isFinite(first.x) && Number.isFinite(first.y));
  }
  assert.equal(projectSelection(scene, "missing", "iso").visible, false);
});

test("render requests use render_frame only for frame previews", () => {
  assert.deepEqual(renderRequest(), { method: "render", params: {} });
  assert.deepEqual(renderRequest(null), { method: "render", params: {} });
  assert.deepEqual(renderRequest(12), { method: "render_frame", params: { frame: 12 } });
});

test("track loading uses read-only keyframe_list and preserves node order", async () => {
  const calls = [];
  const client = {
    async call(dir, method, params) {
      calls.push({ dir, method, params });
      if (params.node === "empty") {
        return { ok: true, data: { node: "empty", keyframes: [] } };
      }
      return {
        ok: true,
        data: { node: params.node, easing: "linear", loop_mode: "once", keyframes: [{ frame: 4 }] },
      };
    },
  };
  const result = await loadAnimationTracks(client, "/scene", [{ name: "empty" }, { name: "animated" }]);
  assert.equal(result.error, null);
  assert.deepEqual(result.tracks.map((track) => track.node), ["animated"]);
  assert.deepEqual(calls.map((call) => call.method), ["keyframe_list", "keyframe_list"]);
  assert.ok(calls.every((call) => call.dir === "/scene"));
});

test("track loading returns clean RPC and transport errors", async () => {
  const rpcFailure = await loadAnimationTracks(
    { async call() { return { ok: false, error: { code: "not_found", message: "missing node" } }; } },
    ".",
    [{ name: "ghost" }],
  );
  assert.deepEqual(rpcFailure.error, { code: "not_found", message: "missing node" });
  const transportFailure = await loadAnimationTracks(
    { async call() { throw new Error("serve exited"); } },
    ".",
    [{ name: "node" }],
  );
  assert.deepEqual(transportFailure.error, { code: "io", message: "serve exited" });
  const malformed = await loadAnimationTracks(
    { async call() { return { ok: true, data: {} }; } },
    ".",
    [{ name: "node" }],
  );
  assert.equal(malformed.error.code, "invalid_response");
});
