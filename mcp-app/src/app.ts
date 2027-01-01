import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";

type Vec3Arr = [number, number, number];
type ViewMode = "front" | "side" | "top" | "iso";
type TabMode = "outliner" | "props" | "snaps" | "log";

interface AabbData {
  min: Vec3Arr;
  max: Vec3Arr;
}

interface NodeFlags {
  triangles: number;
  vertices: number;
  edges: number;
  boundary_edges: number;
  non_manifold_edges: number;
  non_manifold_vertices: number;
  watertight: boolean;
  oriented: boolean;
  manifold: boolean;
}

interface SceneNode {
  name: string;
  parent: string | null;
  aabb: AabbData;
  world_aabb: AabbData | null;
  flags: NodeFlags;
}

interface SceneData {
  schema: string;
  units: string;
  max_tris: number;
  total_tris: number;
  node_count: number;
  nodes: SceneNode[];
  overlaps: Array<{ a: string; b: string }>;
}

interface ActivityItem {
  ts: string;
  action: string;
  detail: string;
  ok: boolean;
}

interface UiState {
  dir: string;
  view: ViewMode;
  size: number;
  ok: boolean;
  error: { code: string; message: string } | null;
  scene: SceneData | null;
  summary: { objects: number; total_tris: number; max_tris: number } | null;
  snapshots: string[];
  previewDataUrl: string | null;
  previewError: string | null;
  activity: ActivityItem[];
  lastAction: string | null;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const app = new App({ name: "Blood Blender", version: "0.1.0" }, {});

let currentState: UiState | null = null;
let selectedNode: string | null = null;
let activeTab: TabMode = "outliner";
let busy = false;

// Viewport pan/zoom state (pure client transform for crisp inspection).
let zoom = 1;
let panX = 0;
let panY = 0;
let dragging = false;
let dragStartX = 0;
let dragStartY = 0;
let gridVisible = true;

function applyStageTransform() {
  $("vp-stage").style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
  $("vp-zoom").textContent = `${Math.round(zoom * 100)}%`;
}

function resetCamera() {
  zoom = 1;
  panX = 0;
  panY = 0;
  applyStageTransform();
}

// Render an accurate XYZ orientation gizmo matching the active camera view.
function renderGizmo(view: ViewMode) {
  const axes: Record<ViewMode, Array<{ label: string; x: number; y: number; color: string }>> = {
    iso: [
      { label: "X", x: 18, y: 10, color: "#f05a5a" },
      { label: "Y", x: 0, y: -20, color: "#4dc96e" },
      { label: "Z", x: -18, y: 10, color: "#4d9cff" },
    ],
    front: [
      { label: "X", x: 20, y: 0, color: "#f05a5a" },
      { label: "Y", x: 0, y: -20, color: "#4dc96e" },
      { label: "Z", x: 0, y: 0, color: "#4d9cff" },
    ],
    side: [
      { label: "Z", x: -20, y: 0, color: "#4d9cff" },
      { label: "Y", x: 0, y: -20, color: "#4dc96e" },
      { label: "X", x: 0, y: 0, color: "#f05a5a" },
    ],
    top: [
      { label: "X", x: 20, y: 0, color: "#f05a5a" },
      { label: "Z", x: 0, y: 20, color: "#4d9cff" },
      { label: "Y", x: 0, y: 0, color: "#4dc96e" },
    ],
  };

  const svg = $("vp-gizmo");
  const list = axes[view] || axes.iso;
  const parts: string[] = [
    `<circle cx="0" cy="0" r="24" fill="rgba(18,20,26,0.55)" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>`,
  ];
  for (const a of list) {
    if (a.x !== 0 || a.y !== 0) {
      parts.push(`<line x1="0" y1="0" x2="${a.x}" y2="${a.y}" stroke="${a.color}" stroke-width="2" stroke-linecap="round"/>`);
      parts.push(`<circle cx="${a.x}" cy="${a.y}" r="5.5" fill="${a.color}"/>`);
      parts.push(`<text x="${a.x}" y="${a.y + 2.8}" font-size="6.8" font-weight="700" font-family="ui-monospace,Consolas,monospace" text-anchor="middle" fill="#0d0f12">${a.label}</text>`);
    } else {
      parts.push(`<circle cx="0" cy="0" r="4.2" fill="${a.color}" opacity="0.9"/>`);
    }
  }
  svg.innerHTML = parts.join("");
}

function fmtCompact(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return String(n);
}

function fmtNum(n: number | undefined): string {
  if (typeof n !== "number") return "—";
  return Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/\.?0+$/, "");
}

function setBusy(on: boolean, label?: string) {
  busy = on;
  $<HTMLButtonElement>("btn-refresh").disabled = on;
  const busyEl = $("vp-busy");
  const led = $("status-led");
  led.classList.toggle("busy", on);
  if (on && label) {
    busyEl.textContent = label;
    busyEl.classList.remove("hidden");
    $("status-text").textContent = label;
  } else {
    busyEl.classList.add("hidden");
    if (currentState?.lastAction) {
      $("status-text").textContent = currentState.lastAction;
    } else {
      $("status-text").textContent = "Ready";
    }
  }
}

function setTab(tab: TabMode) {
  activeTab = tab;
  document.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
  $("pane-outliner").classList.toggle("hidden", tab !== "outliner");
  $("pane-props").classList.toggle("hidden", tab !== "props");
  $("pane-snaps").classList.toggle("hidden", tab !== "snaps");
  $("pane-log").classList.toggle("hidden", tab !== "log");
}

function makeAxisRow(label: string, vec: Vec3Arr | undefined | null): HTMLElement {
  const wrap = document.createElement("div");
  wrap.style.marginBottom = "5px";
  const k = document.createElement("div");
  k.className = "prop-k";
  k.style.fontSize = "10px";
  k.textContent = label;
  wrap.appendChild(k);

  const row = document.createElement("div");
  row.className = "axis-row";
  const axes: Array<[string, string, number | undefined]> = [
    ["X", "x", vec?.[0]],
    ["Y", "y", vec?.[1]],
    ["Z", "z", vec?.[2]],
  ];
  for (const [name, cls, val] of axes) {
    const cell = document.createElement("div");
    cell.className = "axis-cell";
    const tag = document.createElement("span");
    tag.className = `axis-tag ${cls}`;
    tag.textContent = name;
    const num = document.createElement("span");
    num.textContent = fmtNum(val);
    cell.append(tag, num);
    row.appendChild(cell);
  }
  wrap.appendChild(row);
  return wrap;
}

function renderPropsPane(state: UiState) {
  const pane = $("pane-props");
  pane.innerHTML = "";
  const nodes = state.scene?.nodes ?? [];
  const node = nodes.find((n) => n.name === selectedNode) || null;

  if (node) {
    const headGroup = document.createElement("div");
    headGroup.className = "prop-group";
    headGroup.style.marginBottom = "6px";
    headGroup.innerHTML = `<div class="prop-title">Object</div>`;
    const kv = document.createElement("div");
    kv.className = "prop-kv";
    for (const [k, v] of [
      ["Name", node.name],
      ["Parent", node.parent || "Scene Root"],
      ["Triangles", String(node.flags.triangles)],
      ["Vertices", String(node.flags.vertices)],
      ["Edges", String(node.flags.edges)],
      ["Boundary", String(node.flags.boundary_edges)],
      ["Non-man", `${node.flags.non_manifold_edges}e / ${node.flags.non_manifold_vertices}v`],
    ]) {
      const ke = document.createElement("span");
      ke.className = "prop-k";
      ke.textContent = k;
      const ve = document.createElement("span");
      ve.className = "prop-v";
      ve.textContent = v;
      kv.append(ke, ve);
    }
    headGroup.appendChild(kv);
    pane.appendChild(headGroup);

    const boundsGroup = document.createElement("div");
    boundsGroup.className = "prop-group";
    boundsGroup.style.marginBottom = "6px";
    boundsGroup.innerHTML = `<div class="prop-title">Bounding Box</div>`;
    boundsGroup.append(
      makeAxisRow("World Min", node.world_aabb?.min),
      makeAxisRow("World Max", node.world_aabb?.max),
    );
    pane.appendChild(boundsGroup);

    const flagGroup = document.createElement("div");
    flagGroup.className = "prop-group";
    flagGroup.innerHTML = `<div class="prop-title">Topology</div>`;
    const fg = document.createElement("div");
    fg.className = "flag-grid";
    for (const [label, ok] of [
      ["Watertight", node.flags.watertight],
      ["Oriented", node.flags.oriented],
      ["Manifold", node.flags.manifold],
    ] as const) {
      const pill = document.createElement("div");
      pill.className = `flag-pill${ok ? "" : " bad"}`;
      pill.textContent = ok ? label : `✗ ${label}`;
      fg.appendChild(pill);
    }
    flagGroup.appendChild(fg);
    pane.appendChild(flagGroup);
    return;
  }

  // Scene-level properties when no object is selected.
  const sceneGroup = document.createElement("div");
  sceneGroup.className = "prop-group";
  sceneGroup.innerHTML = `<div class="prop-title">Scene</div>`;
  const kv = document.createElement("div");
  kv.className = "prop-kv";
  const tris = state.summary?.total_tris ?? state.scene?.total_tris ?? 0;
  const maxTris = state.summary?.max_tris ?? state.scene?.max_tris ?? 200000;
  for (const [k, v] of [
    ["Objects", String(state.summary?.objects ?? nodes.length)],
    ["Triangles", `${tris} / ${maxTris}`],
    ["Units", state.scene?.units ?? "m"],
    ["Overlaps", String(state.scene?.overlaps?.length ?? 0)],
    ["Schema", state.scene?.schema ?? "—"],
  ]) {
    const ke = document.createElement("span");
    ke.className = "prop-k";
    ke.textContent = k;
    const ve = document.createElement("span");
    ve.className = "prop-v";
    ve.textContent = v;
    kv.append(ke, ve);
  }
  sceneGroup.appendChild(kv);
  pane.appendChild(sceneGroup);

  const hint = document.createElement("div");
  hint.className = "empty-note";
  hint.textContent = "Click any object in Outliner to inspect its bounds and topology.";
  pane.appendChild(hint);
}

function renderState(state: UiState | null | undefined) {
  if (!state) return;
  currentState = state;

  // Keep selection valid across scene reloads.
  const nodes = state.scene?.nodes ?? [];
  if (selectedNode && !nodes.some((n) => n.name === selectedNode)) {
    selectedNode = null;
  }

  const dirParts = state.dir.split(/[\\/]/);
  $("dir-chip").textContent = dirParts[dirParts.length - 1] || state.dir;
  $("dir-chip").title = state.dir;

  const objs = state.summary?.objects ?? nodes.length;
  const tris = state.summary?.total_tris ?? state.scene?.total_tris ?? 0;
  const maxTris = state.summary?.max_tris ?? state.scene?.max_tris ?? 200000;
  const pct = maxTris > 0 ? Math.min(100, (tris / maxTris) * 100) : 0;

  $("budget-text").textContent = `${fmtCompact(tris)} / ${fmtCompact(maxTris)}`;
  const fill = $("budget-fill");
  fill.style.width = `${pct}%`;
  fill.classList.toggle("warn", pct >= 70 && pct < 90);
  fill.classList.toggle("crit", pct >= 90);

  $("hud-view").textContent = state.view.toUpperCase();
  $("hud-res").textContent = `${state.size}px`;
  $("hud-counts").textContent = `${objs} obj · ${tris} tris`;
  $("cnt-objs").textContent = String(objs);
  $("cnt-snaps").textContent = String(state.snapshots.length);
  $("status-text").textContent = state.lastAction || "Ready";

  renderGizmo(state.view);

  document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === state.view);
  });
  document.querySelectorAll<HTMLButtonElement>("[data-size]").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.size) === state.size);
  });

  const img = $<HTMLImageElement>("viewport-img");
  const empty = $("empty-state");
  if (state.previewDataUrl) {
    img.src = state.previewDataUrl;
    img.classList.remove("hidden");
    empty.classList.add("hidden");
  } else {
    img.classList.add("hidden");
    empty.classList.remove("hidden");
    if (state.previewError) {
      empty.innerHTML = `<strong>Render Unavailable</strong><span>${escapeHtml(state.previewError)}</span>`;
    }
  }

  const errBanner = $("error-banner");
  if (state.error) {
    errBanner.textContent = `${state.error.code}: ${state.error.message}`;
    errBanner.classList.remove("hidden");
  } else {
    errBanner.classList.add("hidden");
  }

  const overlaps = state.scene?.overlaps ?? [];
  const overlapBanner = $("overlap-banner");
  if (overlaps.length > 0) {
    overlapBanner.textContent = `AABB overlap: ${overlaps.map((o) => `${o.a} ↔ ${o.b}`).join(", ")}`;
    overlapBanner.classList.remove("hidden");
  } else {
    overlapBanner.classList.add("hidden");
  }

  // Outliner pane
  const outliner = $("pane-outliner");
  outliner.innerHTML = "";
  if (nodes.length === 0) {
    const emptyNote = document.createElement("div");
    emptyNote.className = "empty-note";
    emptyNote.textContent = "Scene is empty.";
    outliner.appendChild(emptyNote);
  } else {
    for (const node of nodes) {
      const row = document.createElement("div");
      const isSelected = selectedNode === node.name;
      row.className = `tree-row${isSelected ? " selected" : ""}`;
      row.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 2L21 7V17L12 22L3 17V7L12 2Z"/><path d="M12 22V12M12 12L21 7M12 12L3 7"/></svg>`;
      const nameEl = document.createElement("span");
      nameEl.className = "tree-name";
      nameEl.textContent = node.name;
      const metaEl = document.createElement("span");
      metaEl.className = "tree-meta";
      metaEl.textContent = `${node.flags.triangles}t`;
      const dot = document.createElement("span");
      const healthy = node.flags.watertight && node.flags.oriented && node.flags.manifold;
      dot.className = `status-dot${healthy ? "" : " bad"}`;
      dot.title = healthy ? "Watertight, oriented & manifold" : "Check topology in Properties";
      row.append(nameEl, metaEl, dot);

      row.addEventListener("click", () => {
        selectedNode = node.name;
        renderState(currentState);
        setTab("props");
      });
      outliner.appendChild(row);
    }
  }

  renderPropsPane(state);

  // Snapshots pane
  const snapList = $("snap-list");
  snapList.innerHTML = "";
  if (state.snapshots.length === 0) {
    const el = document.createElement("div");
    el.className = "empty-note";
    el.textContent = "No snapshots saved yet.";
    snapList.appendChild(el);
  } else {
    for (const snap of state.snapshots) {
      const item = document.createElement("div");
      item.className = "snap-item";
      const nm = document.createElement("span");
      nm.textContent = snap;
      const btn = document.createElement("button");
      btn.className = "snap-restore";
      btn.textContent = "Restore";
      btn.addEventListener("click", () => void rollbackSnapshot(snap));
      item.append(nm, btn);
      snapList.appendChild(item);
    }
  }

  // Activity log pane
  const logPane = $("pane-log");
  logPane.innerHTML = "";
  const items = state.activity ?? [];
  if (items.length === 0) {
    const none = document.createElement("div");
    none.className = "empty-note";
    none.textContent = "Agent calls will appear here live.";
    logPane.appendChild(none);
  } else {
    for (const item of items) {
      const row = document.createElement("div");
      row.className = "log-row";
      const tag = document.createElement("span");
      tag.className = `log-tag${item.ok ? "" : " fail"}`;
      tag.textContent = item.action;
      const msg = document.createElement("span");
      msg.className = "log-msg";
      msg.textContent = item.detail;
      msg.title = item.detail;
      row.append(tag, msg);
      logPane.appendChild(row);
    }
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c));
}

async function callStateTool(name: string, args: Record<string, unknown>, label: string) {
  if (busy) return;
  setBusy(true, label);
  try {
    const res = await app.callServerTool({ name, arguments: args });
    if (res?.structuredContent) {
      renderState(res.structuredContent as unknown as UiState);
    }
  } catch (err) {
    const errBanner = $("error-banner");
    errBanner.textContent = `UI call failed: ${String((err as Error)?.message || err)}`;
    errBanner.classList.remove("hidden");
  } finally {
    setBusy(false);
  }
}

function refresh(view?: string, size?: number) {
  void callStateTool(
    "app_get_state",
    {
      dir: currentState?.dir,
      view: view || currentState?.view || "iso",
      size: size || currentState?.size || 512,
    },
    "Rendering...",
  );
}

function saveSnapshot(customName?: string) {
  const input = $<HTMLInputElement>("snap-name");
  const name = (customName ?? input.value).trim();
  if (!name) return;
  if (!customName) input.value = "";
  void callStateTool("app_snapshot", { name, dir: currentState?.dir }, `Saving ${name}...`);
}

function rollbackSnapshot(name: string) {
  void callStateTool("app_rollback", { name, dir: currentState?.dir }, `Restoring ${name}...`);
}

// Tabs
document.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((btn) => {
  btn.addEventListener("click", () => setTab(btn.dataset.tab as TabMode));
});

// Camera view & resolution
document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((btn) => {
  btn.addEventListener("click", () => refresh(btn.dataset.view, currentState?.size));
});
document.querySelectorAll<HTMLButtonElement>("[data-size]").forEach((btn) => {
  btn.addEventListener("click", () => refresh(currentState?.view, Number(btn.dataset.size)));
});

// Header & rail actions
$("btn-refresh").addEventListener("click", () => refresh());
$("btn-grid").addEventListener("click", () => {
  gridVisible = !gridVisible;
  $("vp-grid").classList.toggle("off", !gridVisible);
  $("btn-grid").classList.toggle("active", gridVisible);
});
$("btn-reset-cam").addEventListener("click", () => resetCamera());
$("btn-quick-snap").addEventListener("click", () => {
  const n = (currentState?.snapshots?.length ?? 0) + 1;
  saveSnapshot(`snap-${n}`);
  setTab("snaps");
});
$("btn-snap").addEventListener("click", () => saveSnapshot());
$("snap-name").addEventListener("keydown", (e) => {
  if (e.key === "Enter") saveSnapshot();
});

// Pan & zoom inside viewport
const vp = $("viewport");
vp.addEventListener("wheel", (e) => {
  e.preventDefault();
  const factor = e.deltaY < 0 ? 1.12 : 0.89;
  zoom = Math.max(0.4, Math.min(4, zoom * factor));
  applyStageTransform();
}, { passive: false });

vp.addEventListener("pointerdown", (e) => {
  if ((e.target as HTMLElement).closest("button")) return;
  dragging = true;
  dragStartX = e.clientX - panX;
  dragStartY = e.clientY - panY;
  vp.classList.add("panning");
  vp.setPointerCapture(e.pointerId);
});
vp.addEventListener("pointermove", (e) => {
  if (!dragging) return;
  panX = e.clientX - dragStartX;
  panY = e.clientY - dragStartY;
  applyStageTransform();
});
const stopDrag = () => {
  dragging = false;
  vp.classList.remove("panning");
};
vp.addEventListener("pointerup", stopDrag);
vp.addEventListener("pointercancel", stopDrag);
vp.addEventListener("dblclick", (e) => {
  if ((e.target as HTMLElement).closest("button")) return;
  resetCamera();
});

$("btn-attach").addEventListener("click", async () => {
  if (!currentState?.scene) return;
  const s = currentState.scene;
  const overlaps = s.overlaps.map((o) => `${o.a}<->${o.b}`).join(", ") || "none";
  const text = `Blood Blender scene (${currentState.dir}): ${s.node_count} objects, ${s.total_tris}/${s.max_tris} tris, overlaps: ${overlaps}.`;
  await app.updateModelContext({
    content: [
      {
        type: "text",
        text,
        _meta: { "com.google.antigravity/ui": { label: "Blood Blender Scene" } },
      },
    ],
  });
});

// Register handlers BEFORE connect() so no notification is missed.
app.ontoolinput = ({ arguments: args }) => {
  const label = typeof args?.op === "string"
    ? `${args.op}...`
    : typeof args?.kind === "string"
      ? `add ${args.kind}...`
      : "Updating...";
  setBusy(true, label);
};

app.ontoolresult = (result) => {
  setBusy(false);
  if (result?.structuredContent) {
    renderState(result.structuredContent as unknown as UiState);
  }
};

app.onhostcontextchanged = (ctx) => {
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

// Initial gizmo before data arrives
renderGizmo("iso");

async function init() {
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);

  const caps = app.getHostCapabilities();
  if (caps?.updateModelContext) {
    $("btn-attach").classList.remove("hidden");
  }
}

void init();
