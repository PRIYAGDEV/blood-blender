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
      const err = new Error("blender.exe serve exited unexpectedly");
      for (const [, entry] of this.pending) entry.reject(err);
      this.pending.clear();
      if (this.proc === proc) this.proc = null;
    });

    proc.on("error", (err) => {
      for (const [, entry] of this.pending) entry.reject(err);
      this.pending.clear();
      if (this.proc === proc) this.proc = null;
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
  version: "0.1.0",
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
  "scene_add",
  {
    title: "Add 3D Primitive",
    description: "Add a cube, sphere, cylinder, cone, pyramid, or plane (with optional #rrggbb color) to the Blood Blender scene and update the live viewport.",
    inputSchema: {
      kind: z.enum(["cube", "sphere", "cylinder", "cone", "pyramid", "plane"]),
      name: z.string().optional(),
      size: z.number().positive().optional(),
      radius: z.number().positive().optional(),
      height: z.number().positive().optional(),
      segments: z.number().int().min(3).optional(),
      color: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional().describe('Hex color as "#rrggbb"'),
      material_id: z.number().int().min(0).optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ kind, name, size, radius, height, segments, color, material_id, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const params = { kind };
    if (name) params.name = name;
    if (size !== undefined) params.size = size;
    if (radius !== undefined) params.radius = radius;
    if (height !== undefined) params.height = height;
    if (segments !== undefined) params.segments = segments;
    if (color !== undefined) params.color = color;
    if (material_id !== undefined) params.material_id = material_id;
    const res = await client.call(targetDir, "add", params);
    const label = name || kind;
    recordActivity("add", res?.ok ? `Added ${kind} "${label}"` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `Added ${label}` : `Add failed: ${label}` });
    return makeToolResult(JSON.stringify(res), state, !res?.ok);
  },
);

server.registerTool(
  "scene_op",
  {
    title: "Apply Mesh Operation",
    description: "Apply transform (pos/rot/scale), extrude, subdivide, bevel, or material/color to a named object and update the live viewport.",
    inputSchema: {
      target: z.string(),
      op: z.enum(["transform", "extrude", "subdivide", "bevel", "material", "color"]),
      pos: z.string().optional().describe('Translation as "x,y,z"'),
      rot: z.string().optional().describe('Euler rotation in radians as "x,y,z"'),
      scale: z.string().optional().describe('Scale as "x,y,z"'),
      color: z.string().regex(/^#?[0-9a-fA-F]{6}$/).optional().describe('Hex color as "#rrggbb"'),
      material_id: z.number().int().min(0).optional(),
      levels: z.number().int().min(0).max(16).optional(),
      distance: z.number().optional(),
      amount: z.number().optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ target, op, pos, rot, scale, color, material_id, levels, distance, amount, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const params = { target, op };
    if (pos !== undefined) params.pos = pos;
    if (rot !== undefined) params.rot = rot;
    if (scale !== undefined) params.scale = scale;
    if (color !== undefined) params.color = color;
    if (material_id !== undefined) params.material_id = material_id;
    if (levels !== undefined) params.levels = levels;
    if (distance !== undefined) params.distance = distance;
    if (amount !== undefined) params.amount = amount;
    const res = await client.call(targetDir, "op", params);
    const detail = res?.ok ? `${op} on "${target}"` : res?.error?.message || "failed";
    recordActivity("op", detail, Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `${op} ${target}` : `Op failed: ${target}` });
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
  "scene_render",
  {
    title: "Render Scene View",
    description: "Render front, side, top, or iso view to PNG and show it in the live viewport.",
    inputSchema: {
      view: viewSchema,
      out: z.string().optional(),
      width: z.number().int().min(64).max(1024).optional(),
      height: z.number().int().min(64).max(1024).optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ view, out, width, height, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const v = view || lastView;
    const w = width || DEFAULT_SIZE;
    const h = height || DEFAULT_SIZE;
    if (out) {
      const outPath = toPosixPath(resolve(targetDir, out));
      const res = await client.call(targetDir, "render", { view: v, out: outPath, width: w, height: h });
      recordActivity("render", res?.ok ? `Rendered ${v} -> ${out}` : res?.error?.message || "failed", Boolean(res?.ok));
      const state = await buildUiState(targetDir, { view: v, size: Math.min(w, h), lastAction: `Rendered ${v}` });
      return makeToolResult(JSON.stringify(res), state, !res?.ok);
    }
    recordActivity("render", `Rendered ${v} (${w}x${h})`, true);
    const state = await buildUiState(targetDir, { view: v, size: Math.min(w, h), lastAction: `Rendered ${v}` });
    return makeToolResult(
      `Rendered view=${v} (${state.summary?.objects ?? 0} objects, ${state.summary?.total_tris ?? 0} tris).`,
      state,
      Boolean(state.previewError),
    );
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
    title: "Export OBJ",
    description: "Export the current scene as Wavefront OBJ (f a/t/n 1-based faces).",
    inputSchema: {
      out: z.string().optional(),
      dir: dirSchema,
    },
    _meta: INLINE_PANE_META,
  },
  async ({ out, dir }) => {
    const targetDir = resolve(dir || lastDir || getDefaultDir());
    const outFile = out || "out.obj";
    const outPath = toPosixPath(resolve(targetDir, outFile));
    const res = await client.call(targetDir, "export", { out: outPath });
    recordActivity("export", res?.ok ? `Exported ${outFile}` : res?.error?.message || "failed", Boolean(res?.ok));
    const state = await buildUiState(targetDir, { lastAction: res?.ok ? `Exported ${outFile}` : "Export failed" });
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
