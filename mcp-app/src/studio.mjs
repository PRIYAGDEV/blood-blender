export function timelineBounds(tracks) {
  let min = Infinity;
  let max = -Infinity;
  for (const track of Array.isArray(tracks) ? tracks : []) {
    for (const key of Array.isArray(track?.keyframes) ? track.keyframes : []) {
      const frame = Number(key?.frame);
      if (!Number.isSafeInteger(frame) || frame < 0) continue;
      min = Math.min(min, frame);
      max = Math.max(max, frame);
    }
  }
  return min === Infinity ? { min: 0, max: 0 } : { min, max };
}

export function clampFrame(value, min, max) {
  const lo = Math.min(Number(min) || 0, Number(max) || 0);
  const hi = Math.max(Number(min) || 0, Number(max) || 0);
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return Math.round(lo);
  return Math.min(Math.round(hi), Math.max(Math.round(lo), Math.round(numeric)));
}

export function rpcError(envelope, fallback = "RPC call failed") {
  if (envelope === null || envelope === undefined) {
    return { code: "invalid_response", message: fallback };
  }
  const error = envelope?.error ?? envelope?.result?.error ?? null;
  if (error) {
    return {
      code: String(error.code ?? "rpc"),
      message: String(error.message ?? fallback),
    };
  }
  if (envelope?.ok === false || envelope?.result?.ok === false) {
    return { code: "rpc", message: fallback };
  }
  return null;
}

export function inspectWarnings(scene) {
  const warnings = [];
  const add = (severity, kind, message, node = null, related = null) => {
    warnings.push({ severity, kind, message, node, related });
  };
  for (const overlap of Array.isArray(scene?.overlaps) ? scene.overlaps : []) {
    add("warning", "overlap", `Overlap: ${overlap.a} ↔ ${overlap.b}`, overlap.a, overlap.b);
  }
  for (const node of Array.isArray(scene?.nodes) ? scene.nodes : []) {
    const flags = node?.flags ?? {};
    if (node?.world_aabb === null) {
      add("error", "invalid-graph", `${node.name}: world bounds unavailable; check the parent graph`, node.name);
    }
    if (Number(flags.boundary_edges) > 0) {
      add("warning", "boundary", `${node.name}: ${flags.boundary_edges} boundary edges; mesh is open`, node.name);
    }
    if (Number(flags.non_manifold_edges) > 0) {
      add("error", "non-manifold-edge", `${node.name}: ${flags.non_manifold_edges} non-manifold edges`, node.name);
    }
    if (Number(flags.non_manifold_vertices) > 0) {
      add("error", "non-manifold-vertex", `${node.name}: ${flags.non_manifold_vertices} non-manifold vertices`, node.name);
    }
    if (flags.oriented === false) {
      add("warning", "orientation", `${node.name}: triangle orientation is inconsistent`, node.name);
    }
    if (flags.watertight === false && Number(flags.boundary_edges) === 0) {
      add("warning", "watertight", `${node.name}: mesh is not watertight`, node.name);
    }
    if (
      flags.manifold === false &&
      Number(flags.boundary_edges) === 0 &&
      Number(flags.non_manifold_edges) === 0 &&
      Number(flags.non_manifold_vertices) === 0
    ) {
      add("error", "manifold", `${node.name}: mesh is not manifold`, node.name);
    }
  }
  return warnings;
}

export function parseVec3Text(text) {
  const parts = String(text ?? "").split(",").map((part) => part.trim());
  if (parts.length !== 3 || parts.some((part) => part === "")) return null;
  const values = parts.map(Number);
  return values.every(Number.isFinite) ? values : null;
}

function projectedCenter(node, view) {
  const box = node?.world_aabb;
  if (!box) return null;
  const x = (Number(box.min[0]) + Number(box.max[0])) / 2;
  const y = (Number(box.min[1]) + Number(box.max[1])) / 2;
  const z = (Number(box.min[2]) + Number(box.max[2])) / 2;
  if (![x, y, z].every(Number.isFinite)) return null;
  if (view === "front") return [x, y];
  if (view === "side") return [z, y];
  if (view === "top") return [x, -z];
  return [(x - z) * 0.8660254, y - (x + z) * 0.5];
}

export function projectSelection(scene, selectedName, view = "iso") {
  const nodes = Array.isArray(scene?.nodes) ? scene.nodes : [];
  const selected = nodes.find((node) => node?.name === selectedName);
  const selectedPoint = projectedCenter(selected, view);
  if (!selectedPoint) return { visible: false, x: 50, y: 50 };
  const points = nodes.map((node) => projectedCenter(node, view)).filter(Boolean);
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const x = maxX === minX ? 50 : 15 + ((selectedPoint[0] - minX) / (maxX - minX)) * 70;
  const y = maxY === minY ? 50 : 85 - ((selectedPoint[1] - minY) / (maxY - minY)) * 70;
  return { visible: true, x, y };
}
