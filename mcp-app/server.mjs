import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { clampFrame, inspectWarnings, rpcError, timelineBounds } from "./src/studio.mjs";
import { loadAnimationTracks, renderRequest } from "./server-state.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_URI = "ui://blood-blender/viewport.html";
const APP_MIME = "text/html;profile=mcp-app";
const DEFAULT_VIEW = "iso";
const DEFAULT_SIZE = 512;

function getBinaryPath() {
  if (process.env.BLOOD_BLENDER_BIN && existsSync(process.env.BLOOD_BLENDER_BIN)) {
    return process.env.BLOOD_BLENDER_BIN;
  }
  const sibling = resolve(HERE, "..", "blender.exe");
  if (existsSync(sibling)) return sibling;
  const binDir = resolve(HERE, "bin", "blender.exe");
  if (existsSync(binDir)) return binDir;
  return "blender.exe";
}

function getDefaultDir() {
  return process.env.BLOOD_BLENDER_DIR || process.cwd();
}

function getHtmlPath() {
  return process.env.BLOOD_BLENDER_APP_HTML || join(HERE, "dist", "viewport.html");
}

// Persistent line-delimited JSON-RPC bridge to `blender.exe serve`.
class BlenderClient {
  constructor(binary) {
    this.binary = binary;
    this.nextId = 1;
    this.activeDir = null;
    this.proc = null;
    this.buffer = "";
    this.pending = new Map();
    this.queue = Promise.resolve();
  }

  ensureProcess(dir) {
    const resolved = resolve(dir);
    if (!existsSync(resolved)) {
      mkdirSync(resolved, { recursive: true });
    }
    if (this.proc && !this.proc.killed && this.activeDir === resolved) {
      return;
    }
    this.close();
    this.activeDir = resolved;
    this.buffer = "";
    const proc = spawn(this.binary, ["serve", "--dir", resolved], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.proc = proc;

    proc.stdout.setEncoding("utf8");
    proc.stdout.on("data", (chunk) => {
      this.buffer += chunk;
      let nl = this.buffer.indexOf("\n");
      while (nl !== -1) {
        const line = this.buffer.slice(0, nl).trim();
        this.buffer = this.buffer.slice(nl + 1);
        if (line) this.handleLine(line);
        nl = this.buffer.indexOf("\n");
      }
    });

    proc.on("exit", () => {
      if (this.proc !== proc) return;
      const err = new Error("blender.exe serve exited unexpectedly");
      for (const [, entry] of this.pending) entry.reject(err);
      this.pending.clear();
      this.proc = null;
    });

    proc.on("error", (err) => {
      if (this.proc !== proc) return;
      for (const [, entry] of this.pending) entry.reject(err);
      this.pending.clear();
      this.proc = null;
    });
  }

  handleLine(line) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    const entry = this.pending.get(msg.id);
    if (!entry) return;
    this.pending.delete(msg.id);
    if (msg.error) {
      entry.reject(new Error(`RPC ${msg.error.code}: ${msg.error.message}`));
    } else {
      entry.resolve(msg.result);
    }
  }

  call(dir, method, params = {}) {
    const run = () =>
      new Promise((resolvePromise, rejectPromise) => {
        try {
          this.ensureProcess(dir);
        } catch (err) {
          rejectPromise(err);
          return;
        }
        const id = this.nextId++;
        const payload = JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n";
        this.pending.set(id, { resolve: resolvePromise, reject: rejectPromise });
        this.proc.stdin.write(payload, "utf8", (err) => {
          if (err) {
            this.pending.delete(id);
            rejectPromise(err);
          }
        });
      });

    const p = this.queue.then(run, run);
    this.queue = p.then(
      () => undefined,
      () => undefined,
    );
    return p;
  }

  close() {
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
  }
}

const client = new BlenderClient(getBinaryPath());
let lastView = DEFAULT_VIEW;
let lastSize = DEFAULT_SIZE;
let lastDir = getDefaultDir();
const activity = [];

function recordActivity(action, detail, ok = true) {
  activity.unshift({
    ts: new Date().toISOString(),
    action,
    detail,
    ok,
  });
  if (activity.length > 25) activity.length = 25;
}

function toPosixPath(p) {
  return p.replace(/\\/g, "/");
}

let previewSequence = 0;

async function renderPreviewDataUrl(dir, view = lastView, size = lastSize, frame = null) {
  const safeSize = Math.max(64, Math.min(1024, Math.round(size)));
  const sequence = previewSequence++;
  const tmpFile = toPosixPath(join(tmpdir(), `blood-blender-preview-${process.pid}-${sequence}.png`));
  const request = renderRequest(frame);
  try {
    const res = await client.call(dir, request.method, {
      ...request.params,
      view,
      out: tmpFile,
      width: safeSize,
      height: safeSize,
    });
    const actionError = rpcError(res, "render failed");
    if (!res?.ok || !existsSync(tmpFile)) {
      return {
        dataUrl: null,
        error: actionError?.message || "render failed",
        actionError: actionError || { code: "io", message: "render did not create a PNG" },
        size: safeSize,
        view,
        frame,
        light: null,
      };
    }
    const png = readFileSync(tmpFile);
    return {
      dataUrl: `data:image/png;base64,${png.toString("base64")}`,
      error: null,
      actionError: null,
      size: safeSize,
      view,
      frame,
      light: res.data?.light || null,
    };
  } finally {
    try {
      if (existsSync(tmpFile)) unlinkSync(tmpFile);
    } catch {
      // ignore temp cleanup failure
    }
  }
}

async function buildUiState(dir, opts = {}) {
  const targetDir = resolve(dir || lastDir || getDefaultDir());
  lastDir = targetDir;
  const view = opts.view || lastView || DEFAULT_VIEW;
  const size = opts.size || lastSize || DEFAULT_SIZE;
  lastView = view;
  lastSize = size;

  const inspectRes = await client.call(targetDir, "inspect", {});
  let snapshots = [];
  try {
    const snapRes = await client.call(targetDir, "snapshot", { name: "list" });
    if (snapRes?.ok && Array.isArray(snapRes.data)) snapshots = snapRes.data;
  } catch {
    snapshots = [];
  }
  const animation = await loadAnimationTracks(client, targetDir, inspectRes?.data?.nodes || []);
  const bounds = timelineBounds(animation.tracks);

  let preview = { dataUrl: null, error: null, actionError: null, view, size, light: null };
  try {
    preview = await renderPreviewDataUrl(targetDir, view, size);
  } catch (err) {
    preview = {
      dataUrl: null,
      error: String(err?.message || err),
      actionError: { code: "io", message: String(err?.message || err) },
      view,
      size,
      light: null,
    };
  }

  return {
    dir: targetDir,
    view: preview.view || view,
    size: preview.size || size,
    ok: Boolean(inspectRes?.ok),
    error: inspectRes?.error || null,
    actionError: opts.actionError || null,
    scene: inspectRes?.data || null,
    summary: inspectRes?.scene_summary || null,
    snapshots,
    tracks: animation.tracks,
    frameMin: bounds.min,
    frameMax: bounds.max,
    timelineError: animation.error?.message || null,
    warnings: inspectWarnings(inspectRes?.data),
    light: preview.light || null,
    previewDataUrl: preview.dataUrl,
    previewError: preview.error,
    activity: activity.slice(0, 12),
    lastAction: opts.lastAction || null,
  };
}

function makeToolResult(summaryText, structuredContent, isError = false) {
  return {
    isError,
    content: [{ type: "text", text: summaryText }],
    structuredContent,
  };
}

const server = new McpServer({
  name: "blood-blender",
  version: "0.2.0",
});

// UI resource served to Antigravity (and any MCP Apps host).
server.resource(
  "viewport",
  APP_URI,
  {
    description: "Interactive side-pane studio viewport for blood-blender",
    mimeType: APP_MIME,
    _meta: {
      ui: { prefersBorder: false },
    },
  },
  async () => {
    const htmlPath = getHtmlPath();
    if (!existsSync(htmlPath)) {
      throw new Error(`Viewport HTML not found at ${htmlPath}. Run 'npm run build' in mcp-app.`);
    }
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: APP_MIME,
          text: readFileSync(htmlPath, "utf8"),
        },
      ],
    };
  },
);

const PANE_META = {
  ui: { resourceUri: APP_URI },
  "com.google.antigravity/ui": {
    entrypoints: [
      { type: "aux_pane", title: "Blood Blender", hideFloatingComposer: true },
      { type: "global", title: "Blood Blender" },
    ],
  },
};

// Scene mutation/query tools intentionally omit `entrypoints` and `resourceUri`
// so bulk agent calls (scene_add, scene_op, etc.) never spam new side-pane tabs.
// Only `open_viewport` opens the Blood Blender side-pane tab.
const INLINE_PANE_META = {};

const APP_ONLY_META = {
  ui: { visibility: ["app"] },
};

const dirSchema = z.string().optional().describe("Workspace directory containing scene.json");
const viewSchema = z.enum(["front", "side", "top", "iso"]).optional().describe("Camera view");
const vec3Schema = z.union([z.string(), z.array(z.number()).length(3)]);
const pathTraceRenderSchema = {
  path_tracing: z.boolean().optional(),
  path_samples: z.number().int().min(1).max(32).optional(),
  path_seed: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
  path_bounces: z.number().int().min(1).max(6).optional(),
  denoise: z.boolean().optional(),
  motion_blur: z.boolean().optional(),
  motion_shutter: z.number().min(0).max(1).optional(),
  dof_aperture: z.number().min(0).max(1).optional(),
  dof_focus_distance: z.number().positive().optional(),
};

server.registerTool(
  "open_viewport",
  {
    title: "Blood Blender",
    description: "Open the live Blood Blender 3D side-pane studio viewport and inspect the active scene.",
    inputSchema: {
      dir: dirSchema,
      view: viewSchema,
      size: z.number().int().min(64).max(1024).optional().describe("Preview resolution in pixels"),
    },
    _meta: PANE_META,
  },
  async ({ dir, view, size }) => {
    const state = await buildUiState(dir, { view, size, lastAction: "Opened viewport" });
    const count = state.summary?.objects ?? 0;
    const tris = state.summary?.total_tris ?? 0;
    return makeToolResult(
      `Blood Blender viewport open (${state.dir}): ${count} objects, ${tris} tris, view=${state.view}.`,
      state,
      !state.ok,
    );
  },
);

server.registerTool(
  "scene_new",
  {
    title: "New Blood Blender Scene",
    description: "Create or reset scene.json in the workspace directory and update the live viewport.",
    inputSchema: { dir: dirSchema },
    _meta: INLINE_PANE_META,
  },
  async ({ dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "new", {});
    recordActivity("new", res?.ok ? "Reset empty scene" : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: "Created empty scene" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_create",
  {
    title: "Create Scene (Atomic Batch)",
    description: "Create an entire Blood Blender scene (objects, named materials, lights, particles, camera) in one atomic validated call.",
    inputSchema: {
      objects: z.array(z.record(z.any())).optional(),
      nodes: z.array(z.record(z.any())).optional(),
      materials: z.array(z.record(z.any())).optional(),
      lights: z.array(z.record(z.any())).optional(),
      particles: z.array(z.record(z.any())).optional(),
      camera: z.record(z.any()).optional(),
      settings: z.record(z.any()).optional(),
      units: z.string().optional(),
      max_tris: z.number().int().positive().optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ objects, nodes, materials, lights, particles, camera, settings, units, max_tris, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const params = {};
    if (objects !== undefined) params.objects = objects;
    if (nodes !== undefined) params.nodes = nodes;
    if (materials !== undefined) params.materials = materials;
    if (lights !== undefined) params.lights = lights;
    if (particles !== undefined) params.particles = particles;
    if (camera !== undefined) params.camera = camera;
    if (settings !== undefined) params.settings = settings;
    if (units !== undefined) params.units = units;
    if (max_tris !== undefined) params.max_tris = max_tris;
    const res = await client.call(targetDir, "create_scene", params);
    const count = res?.scene_summary?.objects ?? 0;
    recordActivity("create_scene", res?.ok ? `Created scene (${count} objects)` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `Created ${count} objects` : "create_scene failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_patch",
  {
    title: "Patch Scene",
    description: "Upsert partial objects/materials/lights/particles or remove named items without replacing the whole scene.",
    inputSchema: {
      objects: z.array(z.record(z.any())).optional(),
      materials: z.array(z.record(z.any())).optional(),
      lights: z.array(z.record(z.any())).optional(),
      particles: z.array(z.record(z.any())).optional(),
      remove_objects: z.array(z.string()).optional(),
      remove_materials: z.array(z.string()).optional(),
      remove_lights: z.array(z.string()).optional(),
      remove_particles: z.array(z.string()).optional(),
      camera: z.record(z.any()).optional(),
      settings: z.record(z.any()).optional(),
      units: z.string().optional(),
      max_tris: z.number().int().positive().optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ dir, ...rest }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "scene_patch", rest);
    recordActivity("patch", res?.ok ? "Patched scene" : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? "Patched scene" : "Patch failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_diff",
  {
    title: "Diff Scene",
    description: "Compare the current scene against another scene document, or compare explicit before/after documents.",
    inputSchema: {
      scene: z.record(z.any()).optional(),
      other: z.record(z.any()).optional(),
      before: z.record(z.any()).optional(),
      after: z.record(z.any()).optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ dir, ...rest }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "scene_diff", rest);
    return makeToolResult(JSON.stringify(res), undefined, !res?.ok);
  },
);

server.registerTool(
  "scene_auto_layout",
  {
    title: "Auto-Layout Objects",
    description: "Arrange root objects deterministically using grid, align, or snap_to_ground.",
    inputSchema: {
      mode: z.enum(["grid", "align", "snap_to_ground"]),
      columns: z.number().int().min(0).optional(),
      gap: z.number().min(0).optional(),
      ground: z.number().optional(),
      axis: z.enum(["x", "y", "z"]).optional(),
      align: z.enum(["min", "center", "max"]).optional(),
      at: z.number().optional(),
      objects: z.array(z.string()).optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ dir, ...rest }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "auto_layout", rest);
    recordActivity("layout", res?.ok ? `Auto-layout: ${rest.mode}` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `Layout: ${rest.mode}` : "Layout failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_light",
  {
    title: "Set Directional Light",
    description: "Configure the active directional light (direction, intensity/energy, color, shadows).",
    inputSchema: {
      name: z.string().optional(),
      direction: z.union([z.string(), z.array(z.number()).length(3)]).optional(),
      intensity: z.number().positive().optional(),
      energy: z.number().positive().optional(),
      color: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional(),
      shadows: z.boolean().optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ dir, ...rest }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "light", rest);
    recordActivity("light", res?.ok ? "Updated directional light" : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? "Updated light" : "Light failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_undo",
  {
    title: "Undo Last Mutation",
    description: "Restore the previous scene state from persistent history (.history.json).",
    inputSchema: { dir: dirSchema },
    _meta: INLINE_PANE_META,
  },
  async ({ dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "undo", {});
    recordActivity("undo", res?.ok ? "Undid last change" : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? "Undid last change" : "Nothing to undo" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_redo",
  {
    title: "Redo Mutation",
    description: "Re-apply a previously undone scene mutation from persistent history.",
    inputSchema: { dir: dirSchema },
    _meta: INLINE_PANE_META,
  },
  async ({ dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "redo", {});
    recordActivity("redo", res?.ok ? "Redid change" : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? "Redid change" : "Nothing to redo" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_history",
  {
    title: "History Status",
    description: "Return persistent undo/redo stack counts.",
    inputSchema: { dir: dirSchema },
    _meta: INLINE_PANE_META,
  },
  async ({ dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "history", {});
    return makeToolResult(JSON.stringify(res), undefined, !res?.ok);
  },
);

server.registerTool(
  "scene_import",
  {
    title: "Import Mesh",
    description: "Import OBJ, ASCII PLY, ASCII/binary STL, glTF 2.0 with embedded buffers, ASCII FBX, ASCII USDA/USD, or uncompressed little-endian .blend mesh data into the current scene.",
    inputSchema: {
      path: z.string(),
      name: z.string().optional(),
      format: z.enum(["obj", "ply", "stl", "gltf", "fbx", "usd", "usda", "blend"]).optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ path, name, format, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const params = { path: toPosixPath(resolve(targetDir, path)) };
    if (name !== undefined) params.name = name;
    if (format) params.format = format;
    const res = await client.call(targetDir, "import", params);
    recordActivity("import", res?.ok ? `Imported ${name || path}` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `Imported ${name || path}` : "Import failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_keyframe",
  {
    title: "Animation Keyframes",
    description: "Set, list, or delete deterministic animation keyframes (pos/rot/scale with easing & loop modes).",
    inputSchema: {
      action: z.enum(["set", "list", "delete"]),
      target: z.string().optional(),
      frame: z.number().int().min(0).optional(),
      pos: z.union([z.string(), z.array(z.number()).length(3)]).optional(),
      rot: z.union([z.string(), z.array(z.number()).length(3)]).optional(),
      scale: z.union([z.string(), z.array(z.number()).length(3)]).optional(),
      easing: z.enum(["linear", "smoothstep", "ease_in", "ease_out", "step"]).optional(),
      loop: z.enum(["once", "clamp", "loop", "pingpong"]).optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ action, dir, ...rest }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const method = action === "set" ? "keyframe_set" : action === "list" ? "keyframe_list" : "keyframe_delete";
    const res = await client.call(targetDir, method, rest);
    recordActivity("keyframe", res?.ok ? `keyframe ${action}` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `Keyframe ${action}` : "Keyframe failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_render_frame",
  {
    title: "Render Animation Frame",
    description: "Render deterministic frame N with optional fixed-seed path tracing, HDR denoising, five-tap motion blur, and depth of field.",
    inputSchema: {
      frame: z.number().int().min(0),
      view: viewSchema,
      out: z.string().optional(),
      width: z.number().int().min(64).max(2048).optional(),
      height: z.number().int().min(64).max(2048).optional(),
      ssaa: z.union([z.literal(1), z.literal(2), z.literal(4)]).optional(),
      shadows: z.boolean().optional(),
      bloom_threshold: z.number().min(0).max(1).optional(),
      bloom_radius: z.number().min(0).max(32).optional(),
      bloom_intensity: z.number().min(0).max(4).optional(),
      ...pathTraceRenderSchema,
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ dir, out, ...rest }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const params = { ...rest };
    if (out) params.out = toPosixPath(resolve(targetDir, out));
    const res = await client.call(targetDir, "render_frame", params);
    recordActivity("render_frame", res?.ok ? `Rendered frame ${rest.frame}` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { view: rest.view, lastAction: res?.ok ? `Frame ${rest.frame}` : "Frame render failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_physics",
  {
    title: "Deterministic Physics",
    description: "Configure fixed-timestep rigid-body or pinned cloth simulation, or bake a rigid body to linear keyframes.",
    inputSchema: {
      action: z.enum(["body", "cloth", "bake"]),
      node: z.string(),
      start: z.number().int().nonnegative().optional(),
      end: z.number().int().nonnegative().optional(),
      mass: z.number().positive().optional(),
      velocity: vec3Schema.optional(),
      angular_velocity: vec3Schema.optional(),
      gravity: z.boolean().optional(),
      restitution: z.number().min(0).max(1).optional(),
      fixed: z.boolean().optional(),
      pinned: z.array(z.number().int().nonnegative()).optional(),
      damping: z.number().min(0).max(1).optional(),
      stiffness: z.number().min(0).max(1).optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ action, dir, ...rest }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "physics", { action, ...rest });
    recordActivity("physics", res?.ok ? `Physics ${action}` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `Physics ${action}` : "Physics failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_rig",
  {
    title: "Skeletal Rig and IK",
    description: "Set bones, skin weights, pose keyframes, or solve deterministic two-bone IK.",
    inputSchema: {
      action: z.enum(["set", "skin", "pose", "ik"]),
      node: z.string().optional(),
      target: vec3Schema.optional().describe("Node name for mutations or IK target position"),
      bone: z.string().optional(),
      parent: z.string().nullable().optional(),
      frame: z.number().int().nonnegative().optional(),
      vertex: z.number().int().nonnegative().optional(),
      weight: z.number().min(0).max(1).optional(),
      head: vec3Schema.optional(),
      tail: vec3Schema.optional(),
      rot: vec3Schema.optional(),
      pos: vec3Schema.optional(),
      root: vec3Schema.optional(),
      joint: vec3Schema.optional(),
      end: vec3Schema.optional(),
      bend: vec3Schema.optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ action, dir, ...rest }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "rig", { action, ...rest });
    recordActivity("rig", res?.ok ? `Rig ${action}` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `Rig ${action}` : "Rig failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_particle",
  {
    title: "Deterministic Particle Emitter",
    description: "Set, list, or delete a seeded point, sphere, box, or object-surface particle emitter. Particles have frame lifetime, velocity, optional gravity, per-particle size and named materials, and render as instanced spheres.",
    inputSchema: {
      action: z.enum(["set", "list", "delete"]),
      name: z.string().optional(),
      kind: z.enum(["point", "sphere", "box", "surface"]).optional(),
      target: z.string().nullable().optional(),
      origin: vec3Schema.optional(),
      pos: vec3Schema.optional(),
      extent: vec3Schema.optional(),
      radius: z.number().nonnegative().optional(),
      count: z.number().int().min(1).max(4096).optional(),
      lifetime: z.number().int().min(1).max(1000000).optional(),
      velocity: vec3Schema.optional(),
      gravity: z.boolean().optional(),
      size: z.number().positive().optional(),
      size_min: z.number().positive().optional(),
      size_max: z.number().positive().optional(),
      material: z.string().nullable().optional(),
      materials: z.array(z.string().min(1)).optional(),
      seed: z.number().int().nonnegative().optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ action, dir, ...rest }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const method = action === "set" ? "particle_set" : action === "list" ? "particle_list" : "particle_delete";
    const res = await client.call(targetDir, method, rest);
    recordActivity("particle", res?.ok ? `Particle ${action}` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `Particle ${action}` : "Particle failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_add",
  {
    title: "Add 3D Primitive",
    description: "Add primitives including cubes, spheres, capsules, lathes, tori, beveled curves, text, and metaballs with TRS, PBR/refractive materials, and PNG textures.",
    inputSchema: {
      kind: z.enum(["cube", "sphere", "cylinder", "cone", "pyramid", "plane", "capsule", "lathe", "torus", "curve", "text", "metaball"]),
      name: z.string().optional(),
      size: z.number().positive().optional(),
      radius: z.number().positive().optional(),
      height: z.number().positive().optional(),
      major_radius: z.number().positive().optional(),
      minor_radius: z.number().positive().optional(),
      profile: z.string().optional().describe('Lathe profile as "r,y;r,y;..."'),
      points: z.string().optional().describe('Curve points as "x,y,z;x,y,z;..."'),
      balls: z.string().optional().describe('Metaballs as "x,y,z,radius;..."'),
      text: z.string().optional().describe('Text for the built-in vector font'),
      depth: z.number().positive().optional(),
      resolution: z.number().int().min(4).max(64).optional(),
      segments: z.number().int().min(3).optional(),
      rings: z.number().int().min(2).optional(),
      pos: z.string().optional().describe('Translation as "x,y,z"'),
      rot: z.string().optional().describe('Euler rotation in degrees as "x,y,z"'),
      scale: z.string().optional().describe('Scale as "x,y,z"'),
      color: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional().describe('Hex color as "#rrggbb"'),
      metallic: z.number().min(0).max(1).optional(),
      roughness: z.number().min(0).max(1).optional(),
      emission: z.number().min(0).optional(),
      alpha: z.number().min(0).max(1).optional(),
      transmission: z.number().min(0).max(1).optional(),
      ior: z.number().min(1).max(3).optional(),
      thickness: z.number().min(0).max(16).optional(),
      texture: z.string().min(1).nullable().optional().describe("PNG albedo path relative to the scene directory"),
      normal_texture: z.string().min(1).nullable().optional().describe("PNG tangent-space normal map"),
      bump_texture: z.string().min(1).nullable().optional().describe("PNG height map"),
      texture_repeat: vec3Schema.optional(),
      texture_offset: vec3Schema.optional(),
      normal_strength: z.number().min(0).max(4).optional(),
      bump_strength: z.number().min(0).max(4).optional(),
      material_id: z.number().int().min(0).optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ dir, ...rest }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "add", rest);
    const label = rest.name || rest.kind;
    recordActivity("add", res?.ok ? `Added ${rest.kind} "${label}"` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `Added ${label}` : `Add failed: ${label}` });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_op",
  {
    title: "Apply Mesh Operation",
    description: "Apply transform, proportional editing, vertex/edge/face/grid snapping, extrude, solidify, subdivision, decimate, knife/loop cut, bevel, weld, hole filling, UV projection, PBR/refractive/PNG-texture material, color, or boolean to a named object.",
    inputSchema: {
      target: z.string(),
      op: z.enum(["transform", "proportional", "extrude", "solidify", "subdivide", "subsurface", "decimate", "knife", "loopcut", "bevel", "material", "color", "boolean", "weld", "fill_holes", "uv"]),
      pos: z.string().optional().describe('Translation as "x,y,z"'),
      rot: z.string().optional().describe('Euler rotation in degrees as "x,y,z"'),
      scale: z.string().optional().describe('Scale as "x,y,z"'),
      proportional: z.boolean().optional().describe("Apply a weighted mesh-local TRS delta"),
      center: vec3Schema.optional().describe("Proportional center or snap anchor"),
      radius: z.number().positive().max(1000000).optional().describe("Proportional radius"),
      falloff: z.enum(["smoothstep", "linear", "constant"]).optional(),
      snap: z.enum(["vertex", "edge", "face", "grid"]).optional(),
      snap_target: z.string().optional().describe("Target object for vertex/edge/face snapping"),
      grid: z.number().positive().max(1000000).optional().describe("Grid spacing for grid snapping"),
      color: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional().describe('Hex color as "#rrggbb"'),
      metallic: z.number().min(0).max(1).optional(),
      roughness: z.number().min(0).max(1).optional(),
      emission: z.number().min(0).optional(),
      alpha: z.number().min(0).max(1).optional(),
      transmission: z.number().min(0).max(1).optional(),
      ior: z.number().min(1).max(3).optional(),
      thickness: z.number().min(0).max(16).optional(),
      texture: z.string().min(1).nullable().optional().describe("PNG albedo path relative to the scene directory"),
      normal_texture: z.string().min(1).nullable().optional().describe("PNG tangent-space normal map"),
      bump_texture: z.string().min(1).nullable().optional().describe("PNG height map"),
      texture_repeat: vec3Schema.optional(),
      texture_offset: vec3Schema.optional(),
      normal_strength: z.number().min(0).max(4).optional(),
      bump_strength: z.number().min(0).max(4).optional(),
      material_id: z.number().int().min(0).optional(),
      levels: z.number().int().min(0).max(16).optional(),
      ratio: z.number().gt(0).max(1).optional(),
      offset: z.number().gt(0).lt(1).optional(),
      axis: z.enum(["x", "y", "z"]).optional(),
      normal: vec3Schema.optional(),
      distance: z.number().optional(),
      amount: z.number().optional(),
      epsilon: z.number().min(0).max(1000000).optional().describe("Weld distance; default 0.000001"),
      other: z.string().optional().describe("Second object name for boolean op"),
      mode: z.enum(["union", "difference", "intersection", "planar", "box", "cylindrical", "spherical"]).optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ dir, ...rest }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "op", rest);
    const detail = res?.ok ? `${rest.op} on "${rest.target}"` : res?.error?.message || "failed";
    recordActivity("op", detail, Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `${rest.op} ${rest.target}` : `Op failed: ${rest.target}` });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_inspect",
  {
    title: "Inspect Scene",
    description: "Inspect objects, bounds, topology flags, and AABB overlaps and refresh the live viewport.",
    inputSchema: { dir: dirSchema, view: viewSchema },
    _meta: INLINE_PANE_META,
  },
  async ({ dir, view }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    recordActivity("inspect", "Inspected scene", true);
    const state = await buildUiState(targetDir, { view, lastAction: "Inspected scene" });
    return makeToolResult(JSON.stringify(state.scene ?? state.error), state, !state.ok);
  },
);

server.registerTool(
  "scene_perf_render",
  {
    title: "Render Tiled Path Tracing with BVH",
    description: "Render deterministic independent-pixel tiles with optional BVH acceleration and return tile, node-test, and triangle-test statistics. CPU only; no GPU dependency.",
    inputSchema: {
      data: z.record(z.any()).describe("{ tile_size?: 1..512 (default 64), bvh?: boolean (default true) }"),
      view: viewSchema,
      out: z.string().optional(),
      width: z.number().int().min(1).max(2048).optional(),
      height: z.number().int().min(1).max(2048).optional(),
      shadows: z.boolean().optional(),
      projection: z.enum(["orthographic", "perspective"]).optional(),
      camera_pos: z.string().optional(),
      look_at: z.string().optional(),
      up: z.string().optional(),
      fov: z.number().gt(1).lt(179).optional(),
      focal: z.number().positive().optional(),
      roll: z.number().optional(),
      near: z.number().positive().optional(),
      far: z.number().positive().optional(),
      quality: z.boolean().optional(),
      legacy_lighting: z.boolean().optional(),
      tone_map: z.enum(["fiction", "aces", "reinhard"]).optional(),
      exposure: z.number().min(0).max(64).optional(),
      ambient_intensity: z.number().min(0).max(4).optional(),
      shadow_radius: z.number().min(0).max(32).optional(),
      shadow_bias: z.number().min(0).max(16).optional(),
      sky_color: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional(),
      ground_color: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional(),
      bloom_threshold: z.number().min(0).max(1).optional(),
      bloom_radius: z.number().min(0).max(32).optional(),
      bloom_intensity: z.number().min(0).max(4).optional(),
      ...pathTraceRenderSchema,
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ data, view, out, width, height, shadows, projection, dir, ...rest }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const params = { data: data || {}, view: view || lastView, width: width || 256, height: height || 256, path_tracing: true };
    if (shadows !== undefined) params.shadows = shadows;
    if (projection !== undefined) params.projection = projection;
    for (const [key, value] of Object.entries(rest)) {
      if (value !== undefined) params[key] = value;
    }
    params.out = toPosixPath(resolve(targetDir, out || "perf.png"));
    const res = await client.call(targetDir, "perf_render", params);
    const stats = res?.data?.stats;
    recordActivity("perf_render", res?.ok ? `Rendered ${stats?.tiles ?? 0} tiles with ${stats?.triangle_tests ?? 0} triangle tests` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { view, lastAction: res?.ok ? `Rendered ${stats?.tiles ?? 0} performance tiles` : "Performance render failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_render",
  {
    title: "Render Scene View",
    description: "Render to PNG with orthographic/perspective cameras, SSAA, shadows, filmic quality, deterministic bloom, or opt-in fixed-seed path tracing with HDR denoising and depth of field.",
    inputSchema: {
      view: viewSchema,
      out: z.string().optional(),
      width: z.number().int().min(64).max(2048).optional(),
      height: z.number().int().min(64).max(2048).optional(),
      ssaa: z.union([z.literal(1), z.literal(2), z.literal(4)]).optional(),
      shadows: z.boolean().optional(),
      projection: z.enum(["orthographic", "perspective"]).optional().describe('"perspective" uses the camera fields below; ortho presets ignore them'),
      camera_pos: z.string().optional().describe('Camera position "x,y,z" (perspective only)'),
      look_at: z.string().optional().describe('Target point "x,y,z" (perspective only)'),
      up: z.string().optional().describe('Up vector "x,y,z", default "0,1,0"'),
      fov: z.number().gt(1).lt(179).optional().describe("Vertical field of view in degrees; overrides focal"),
      focal: z.number().positive().optional().describe("Focal length in mm on a 36 mm full-frame sensor (default 35)"),
      roll: z.number().optional().describe("Camera roll / Dutch tilt in degrees"),
      near: z.number().positive().optional(),
      far: z.number().positive().optional(),
      quality: z.boolean().optional().describe("Enable the filmic quality shading path"),
      tone_map: z.enum(["fiction", "aces", "reinhard"]).optional(),
      exposure: z.number().min(0).max(64).optional(),
      ambient_intensity: z.number().min(0).max(4).optional(),
      shadow_radius: z.number().min(0).max(32).optional().describe("PCF radius in texels; 0 = hard shadow"),
      shadow_bias: z.number().min(0).max(16).optional(),
      sky_color: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional(),
      ground_color: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional(),
      bloom_threshold: z.number().min(0).max(1).optional(),
      bloom_radius: z.number().min(0).max(32).optional(),
      bloom_intensity: z.number().min(0).max(4).optional(),
      ...pathTraceRenderSchema,
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ view, out, width, height, ssaa, shadows, dir, ...rest }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const v = view || lastView;
    const w = width || DEFAULT_SIZE;
    const h = height || DEFAULT_SIZE;
    const params = { view: v, width: w, height: h };
    if (ssaa !== undefined) params.ssaa = ssaa;
    if (shadows !== undefined) params.shadows = shadows;
    for (const [k, val] of Object.entries(rest)) {
      if (val !== undefined) params[k] = val;
    }
    if (out) params.out = toPosixPath(resolve(targetDir, out));
    const res = await client.call(targetDir, "render", params);
    recordActivity("render", res?.ok ? `Rendered ${v}${params.projection === "perspective" ? " (perspective)" : ""}` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { view: v, size: Math.min(w, h), lastAction: res?.ok ? `Rendered ${v}` : "Render failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_sequence_render",
  {
    title: "Render Video Sequence",
    description: "Render a deterministic timeline of current-scene, solid-color, and PNG clips with opacity and fades to numbered PNG frames, an uncompressed AVI, and a JSON manifest.",
    inputSchema: {
      data: z.record(z.any()).describe("{ fps, start, end, width, height, background?, clips: [{ name, kind: scene|color|image, start, end, opacity?, fade_in?, fade_out?, color?, image? }] }"),
      view: viewSchema,
      out: z.string().optional().describe("Output prefix for numbered PNGs, <prefix>.avi, and <prefix>.json"),
      ssaa: z.union([z.literal(1), z.literal(2), z.literal(4)]).optional(),
      shadows: z.boolean().optional(),
      projection: z.enum(["orthographic", "perspective"]).optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ data, view, out, ssaa, shadows, projection, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const params = { data, view: view || lastView };
    if (ssaa !== undefined) params.ssaa = ssaa;
    if (shadows !== undefined) params.shadows = shadows;
    if (projection !== undefined) params.projection = projection;
    params.out = toPosixPath(resolve(targetDir, out || "sequence"));
    const res = await client.call(targetDir, "sequence_render", params);
    recordActivity("sequence_render", res?.ok ? "Rendered video sequence" : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { view, lastAction: res?.ok ? "Rendered sequence" : "Sequence render failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_grease_render",
  {
    title: "Render Grease Pencil Animation",
    description: "Render deterministic 2D stroke keyframes with linear or smoothstep interpolation, round caps, opacity, and transparent, solid-color, or current-scene backgrounds to numbered PNGs and a JSON manifest.",
    inputSchema: {
      data: z.record(z.any()).describe("{ start, end, width, height, background?: '#rrggbb'|null, scene?: boolean, strokes: [{ name, color?, width?, opacity?, easing?: linear|smoothstep, keys: [{ frame, points: [[x,y],...], opacity? }] }] }"),
      view: viewSchema,
      out: z.string().optional().describe("Output prefix for numbered PNGs and <prefix>.json"),
      ssaa: z.union([z.literal(1), z.literal(2), z.literal(4)]).optional(),
      shadows: z.boolean().optional(),
      projection: z.enum(["orthographic", "perspective"]).optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ data, view, out, ssaa, shadows, projection, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const params = { data, view: view || lastView };
    if (ssaa !== undefined) params.ssaa = ssaa;
    if (shadows !== undefined) params.shadows = shadows;
    if (projection !== undefined) params.projection = projection;
    params.out = toPosixPath(resolve(targetDir, out || "grease"));
    const res = await client.call(targetDir, "grease_render", params);
    recordActivity("grease_render", res?.ok ? "Rendered grease pencil animation" : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { view, lastAction: res?.ok ? "Rendered grease pencil" : "Grease pencil render failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_render_layers",
  {
    title: "Render Layers and Passes",
    description: "Render named object layers to combined, depth, normal, emission, and mask PNGs, then composite them in order with over/add modes and opacity.",
    inputSchema: {
      data: z.record(z.any()).describe("{ layers: [{ name, objects, passes }], composite?: [{ layer, opacity?, mode? }], background?: '#rrggbb'|null }"),
      view: viewSchema,
      out: z.string().optional().describe("Output prefix; writes <prefix>-<layer>-<pass>.png and <prefix>-composite.png"),
      width: z.number().int().min(64).max(2048).optional(),
      height: z.number().int().min(64).max(2048).optional(),
      ssaa: z.union([z.literal(1), z.literal(2), z.literal(4)]).optional(),
      shadows: z.boolean().optional(),
      projection: z.enum(["orthographic", "perspective"]).optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ data, view, out, width, height, ssaa, shadows, projection, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const w = width || DEFAULT_SIZE;
    const h = height || DEFAULT_SIZE;
    const params = { data, view: view || lastView, width: w, height: h };
    if (ssaa !== undefined) params.ssaa = ssaa;
    if (shadows !== undefined) params.shadows = shadows;
    if (projection !== undefined) params.projection = projection;
    params.out = toPosixPath(resolve(targetDir, out || "layers"));
    const res = await client.call(targetDir, "render_layers", params);
    recordActivity("render_layers", res?.ok ? "Rendered layers and composite" : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { view, size: Math.min(w, h), lastAction: res?.ok ? "Rendered layers" : "Layer render failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_asset_index",
  {
    title: "Index Assets and Render Thumbnails",
    description: "Recursively index scene, OBJ, FBX, USD, BLEND, and PNG assets with SHA-256 metadata and deterministic fixed-size PNG thumbnails.",
    inputSchema: {
      data: z.record(z.any()).describe("{ root?: '.', out?: 'asset-browser', recursive?: true, width?: 16..256, height?: 16..256 }"),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ data, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "asset_index", { data: data || {} });
    recordActivity("asset_index", res?.ok ? `Indexed ${res?.data?.count ?? 0} assets` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `Indexed ${res?.data?.count ?? 0} assets` : "Asset index failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_collab",
  {
    title: "Collaborate Through Local Shared Files",
    description: "Publish, sync, or inspect optimistic-concurrency scene collaboration using a local shared JSON state, revision checks, and deterministic conflict preservation. No network service is started.",
    inputSchema: {
      data: z.record(z.any()).describe("{ action: 'publish'|'sync'|'status', shared?: 'shared', author?: 'alice', operation?: 'op-001', base_revision?: 0 }"),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ data, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "collab", { data });
    recordActivity("collab", res?.ok ? `Collaboration ${data?.action || "status"} completed` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `Collaboration ${data?.action || "status"}` : "Collaboration failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_plugin",
  {
    title: "Manage Declarative Plugins",
    description: "Install, list, enable, disable, remove, or invoke validated local declarative plugins with explicit permissions and fixed RPC action allowlists. No native code is loaded.",
    inputSchema: {
      data: z.record(z.any()).describe("{ action: 'install'|'list'|'enable'|'disable'|'remove'|'invoke', name?, manifest?, action_name?, input? }"),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ data, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "plugin", { data });
    recordActivity("plugin", res?.ok ? `Plugin ${data?.action || "list"} completed` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `Plugin ${data?.action || "list"}` : "Plugin operation failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_snapshot",
  {
    title: "Snapshot Scene",
    description: "Save a named snapshot or list snapshots (name='list') and update the live viewport.",
    inputSchema: {
      name: z.string(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ name, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "snapshot", { name });
    recordActivity("snapshot", res?.ok ? `Snapshot "${name}"` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: name === "list" ? "Listed snapshots" : `Saved snapshot ${name}` });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_rollback",
  {
    title: "Rollback Scene",
    description: "Restore a named snapshot and update the live viewport.",
    inputSchema: {
      name: z.string(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ name, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "rollback", { name });
    recordActivity("rollback", res?.ok ? `Rolled back to "${name}"` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `Restored ${name}` : `Rollback failed: ${name}` });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_export",
  {
    title: "Export Scene",
    description: "Export the current scene as OBJ, glTF, PLY, STL, ASCII FBX, or ASCII USDA.",
    inputSchema: {
      out: z.string().optional(),
      format: z.enum(["obj", "gltf", "ply", "stl", "fbx", "usd", "usda"]).optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ out, format, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const outFile = out || (format ? `out.${format}` : "out.obj");
    const outPath = toPosixPath(resolve(targetDir, outFile));
    const params = { out: outPath };
    if (format) params.format = format;
    const res = await client.call(targetDir, "export", params);
    recordActivity("export", res?.ok ? `Exported ${outFile}` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `Exported ${outFile}` : "Export failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_wave",
  {
    title: "Deterministic Feature Wave",
    description: "Set, list, or delete a versioned scene extension. Supports deterministic object constraints, nested collections, fog, hair/fur, ocean, geometry graphs and linked-channel/Fresnel shader graphs, sculpt strokes, voxel retopology, UV texture painting, and HDRI environment lighting; additional features use the same atomic CLI/RPC/MCP route.",
    inputSchema: {
      feature: z.enum(["constraint", "collection", "fog", "hair", "ocean", "geometry", "shader", "sculpt", "retopo", "paint", "hdri"]),
      action: z.enum(["set", "list", "delete"]).default("list"),
      name: z.string().optional(),
      data: z.record(z.any()).optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ feature, action, name, data, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const params = { feature, action };
    if (name) params.name = name;
    else if (action !== "list") params.name = feature;
    if (data !== undefined) params.data = data;
    const res = await client.call(targetDir, "wave", params);
    recordActivity(feature, res?.ok ? `${feature} ${action}` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: `${feature} ${action}` });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

// App-only tools: called by the viewport UI without spending model turns.
server.registerTool(
  "app_get_state",
  {
    title: "Refresh Viewport State",
    description: "Internal app-only state fetch.",
    inputSchema: {
      dir: dirSchema,
      view: viewSchema,
      size: z.number().int().min(64).max(1024).optional(),
    },
    _meta: APP_ONLY_META,
  },
  async ({ dir, view, size }) => {
    const state = await buildUiState(dir, { view, size });
    return makeToolResult("ok", state, !state.ok);
  },
);

server.registerTool(
  "app_preview_frame",
  {
    title: "Preview Animation Frame (UI)",
    description: "Internal app-only non-mutating animation frame preview using render_frame.",
    inputSchema: {
      dir: dirSchema,
      view: viewSchema,
      size: z.number().int().min(64).max(1024).optional(),
      frame: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    },
    _meta: APP_ONLY_META,
  },
  async ({ dir, view, size, frame }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const targetView = view || lastView;
    const targetSize = size || lastSize;
    const safeFrame = clampFrame(frame, 0, Number.MAX_SAFE_INTEGER);
    lastDir = targetDir;
    lastView = targetView;
    lastSize = targetSize;
    let preview;
    try {
      preview = await renderPreviewDataUrl(targetDir, targetView, targetSize, safeFrame);
    } catch (error) {
      const message = String(error?.message || error);
      preview = {
        dataUrl: null,
        error: message,
        actionError: { code: "io", message },
        size: targetSize,
        view: targetView,
        light: null,
      };
    }
    const state = {
      dir: targetDir,
      view: preview.view || targetView,
      size: preview.size || targetSize,
      ok: !preview.actionError,
      error: preview.actionError || null,
      actionError: preview.actionError || null,
      frame: safeFrame,
      light: preview.light || null,
      previewDataUrl: preview.dataUrl,
      previewError: preview.error,
    };
    return makeToolResult(
      preview.actionError ? JSON.stringify(preview.actionError) : `Previewed frame ${safeFrame}`,
      state,
      Boolean(preview.actionError),
    );
  },
);

server.registerTool(
  "app_update_material",
  {
    title: "Update Object Material (UI)",
    description: "Internal app-only material editor backed by the existing op RPC.",
    inputSchema: {
      target: z.string().min(1),
      color: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional(),
      metallic: z.number().min(0).max(1).optional(),
      roughness: z.number().min(0).max(1).optional(),
      emission: z.number().min(0).optional(),
      dir: dirSchema,
    },
    _meta: APP_ONLY_META,
  },
  async ({ target, color, metallic, roughness, emission, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const params = { target, op: "material" };
    if (color !== undefined) params.color = color;
    if (metallic !== undefined) params.metallic = metallic;
    if (roughness !== undefined) params.roughness = roughness;
    if (emission !== undefined) params.emission = emission;
    let res;
    try {
      res = await client.call(targetDir, "op", params);
    } catch (error) {
      res = { ok: false, error: { code: "io", message: String(error?.message || error) } };
    }
    const actionError = rpcError(res, `could not update material on '${target}'`);
    recordActivity("material", res?.ok ? `Updated "${target}"` : actionError.message, !actionError);
    const state = await buildUiState(targetDir, {
      lastAction: actionError ? `Material failed: ${target}` : `Updated material: ${target}`,
      actionError,
    });
    return makeToolResult(JSON.stringify(res), state, Boolean(actionError));
  },
);

server.registerTool(
  "app_update_light",
  {
    title: "Update Active Light (UI)",
    description: "Internal app-only light editor backed by the existing light RPC.",
    inputSchema: {
      name: z.string().min(1).optional(),
      direction: z.array(z.number()).length(3).optional(),
      intensity: z.number().min(0).optional(),
      color: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional(),
      shadows: z.boolean().optional(),
      dir: dirSchema,
    },
    _meta: APP_ONLY_META,
  },
  async ({ name, direction, intensity, color, shadows, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const params = {};
    if (name !== undefined) params.name = name;
    if (direction !== undefined) params.direction = direction;
    if (intensity !== undefined) params.intensity = intensity;
    if (color !== undefined) params.color = color;
    if (shadows !== undefined) params.shadows = shadows;
    let res;
    try {
      res = await client.call(targetDir, "light", params);
    } catch (error) {
      res = { ok: false, error: { code: "io", message: String(error?.message || error) } };
    }
    const actionError = rpcError(res, "could not update active light");
    recordActivity("light", res?.ok ? "Updated active light" : actionError.message, !actionError);
    const state = await buildUiState(targetDir, {
      lastAction: actionError ? "Light update failed" : "Updated active light",
      actionError,
    });
    return makeToolResult(JSON.stringify(res), state, Boolean(actionError));
  },
);

server.registerTool(
  "app_snapshot",
  {
    title: "Save Snapshot (UI)",
    description: "Internal app-only snapshot save.",
    inputSchema: {
      name: z.string(),
      dir: dirSchema,
    },
    _meta: APP_ONLY_META,
  },
  async ({ name, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "snapshot", { name });
    recordActivity("snapshot", res?.ok ? `Saved "${name}"` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `Saved ${name}` : res?.error?.message || "Snapshot failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "app_rollback",
  {
    title: "Rollback Snapshot (UI)",
    description: "Internal app-only rollback.",
    inputSchema: {
      name: z.string(),
      dir: dirSchema,
    },
    _meta: APP_ONLY_META,
  },
  async ({ name, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const res = await client.call(targetDir, "rollback", { name });
    recordActivity("rollback", res?.ok ? `Restored "${name}"` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `Restored ${name}` : res?.error?.message || "Rollback failed" });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

process.on("SIGINT", () => {
  client.close();
  process.exit(0);
});
process.on("SIGTERM", () => {
  client.close();
  process.exit(0);
});

const transport = new StdioServerTransport();
await server.connect(transport);
