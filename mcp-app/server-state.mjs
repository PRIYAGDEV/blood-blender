import { rpcError } from "./src/studio.mjs";

export function renderRequest(frame = null) {
  if (frame === null || frame === undefined) return { method: "render", params: {} };
  return { method: "render_frame", params: { frame } };
}

export async function loadAnimationTracks(client, dir, nodes) {
  const tracks = [];
  for (const node of Array.isArray(nodes) ? nodes : []) {
    const name = String(node?.name ?? "");
    if (!name) continue;
    let res;
    try {
      res = await client.call(dir, "keyframe_list", { node: name });
    } catch (error) {
      return {
        tracks: [],
        error: { code: "io", message: String(error?.message || error) },
      };
    }
    const failure = rpcError(res, `could not list keyframes for '${name}'`);
    if (failure) return { tracks: [], error: failure };
    if (!res?.ok || !res.data || !Array.isArray(res.data.keyframes)) {
      return {
        tracks: [],
        error: { code: "invalid_response", message: `keyframe_list returned invalid data for '${name}'` },
      };
    }
    if (res.data.keyframes.length > 0) tracks.push(res.data);
  }
  return { tracks, error: null };
}
