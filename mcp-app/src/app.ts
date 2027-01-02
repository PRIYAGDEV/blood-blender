import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";
import { clampFrame, parseVec3Text, projectSelection, timelineBounds } from "./studio.mjs";

type Vec3Arr = [number, number, number];
type ViewMode = "front" | "side" | "top" | "iso";
type TabMode = "outliner" | "props" | "warnings" | "snaps" | "log";
type GridMode = "dots" | "grid" | "off";
type BackdropMode = "studio" | "obsidian" | "draft";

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

interface RpcErrorData {
  code: string;
  message: string;
}

interface AnimationTrack {
  node: string;
  easing: string;
  loop_mode: string;
  keyframes: Array<{ frame: number; transform: unknown }>;
}

interface InspectWarning {
  severity: "warning" | "error";
  kind: string;
  message: string;
  node: string | null;
  related: string | null;
}

interface LightState {
  name: string;
  direction: Vec3Arr;
  intensity: number;
  color?: string;
  shadows: boolean;
}

interface UiState {
  dir: string;
  view: ViewMode;
  size: number;
  ok: boolean;
  error: RpcErrorData | null;
  actionError: RpcErrorData | null;
  scene: SceneData | null;
  summary: { objects: number; total_tris: number; max_tris: number } | null;
  snapshots: string[];
  tracks: AnimationTrack[];
  frameMin: number;
  frameMax: number;
  timelineError: string | null;
  warnings: InspectWarning[];
  light: LightState | null;
  previewDataUrl: string | null;
  previewError: string | null;
  activity: ActivityItem[];
  lastAction: string | null;
}

interface FramePreviewState {
  dir: string;
  view: ViewMode;
  size: number;
  ok: boolean;
  error: RpcErrorData | null;
  actionError: RpcErrorData | null;
  frame: number;
  light: LightState | null;
  previewDataUrl: string | null;
  previewError: string | null;
}

interface ToolCallResult {
  state: UiState | null;
  error: RpcErrorData | null;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const app = new App({ name: "Blood Blender", version: "0.1.0" }, {});

let currentState: UiState | null = null;
let selectedNode: string | null = null;
let activeTab: TabMode = "outliner";
let outlinerFilter = "";
let busy = false;

// Viewport interaction state
let zoom = 1;
let panX = 0;
let panY = 0;
let dragging = false;
let dragStartX = 0;
let dragStartY = 0;
let gridMode: GridMode = "dots";
let backdropMode: BackdropMode = "studio";
let dockCollapsed = false;
let currentFrame = 0;
let timelineSignature = "";
let timelineTimer: number | null = null;
let timelineSequence = 0;
let timelinePending = false;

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

function cycleGrid() {
  const order: GridMode[] = ["dots", "grid", "off"];
  gridMode = order[(order.indexOf(gridMode) + 1) % order.length];
  const el = $("vp-grid");
  el.classList.toggle("mode-grid", gridMode === "grid");
  el.classList.toggle("mode-off", gridMode === "off");
  $("btn-grid").classList.toggle("active", gridMode !== "off");
}

function cycleBackdrop() {
  const order: BackdropMode[] = ["studio", "obsidian", "draft"];
  backdropMode = order[(order.indexOf(backdropMode) + 1) % order.length];
  const vp = $("viewport");
  vp.classList.toggle("bg-obsidian", backdropMode === "obsidian");
  vp.classList.toggle("bg-draft", backdropMode === "draft");
  $("btn-backdrop").classList.toggle("active", backdropMode !== "studio");
}

function toggleDock() {
  dockCollapsed = !dockCollapsed;
  $("main-split").classList.toggle("dock-collapsed", dockCollapsed);
  $("btn-toggle-dock").classList.toggle("active", dockCollapsed);
}

// Interactive XYZ Orientation Gizmo — clicking axes snaps camera view.
function renderGizmo(view: ViewMode) {
  type AxisDef = { label: string; x: number; y: number; color: string; snap: ViewMode };
  const axes: Record<ViewMode, AxisDef[]> = {
    iso: [
      { label: "X", x: 19, y: 11, color: "#ff4d5a", snap: "side" },
      { label: "Y", x: 0, y: -22, color: "#35df90", snap: "top" },
      { label: "Z", x: -19, y: 11, color: "#4c9dff", snap: "front" },
    ],
    front: [
      { label: "X", x: 22, y: 0, color: "#ff4d5a", snap: "side" },
      { label: "Y", x: 0, y: -22, color: "#35df90", snap: "top" },
      { label: "Z", x: 0, y: 0, color: "#4c9dff", snap: "iso" },
    ],
    side: [
      { label: "Z", x: -22, y: 0, color: "#4c9dff", snap: "front" },
      { label: "Y", x: 0, y: -22, color: "#35df90", snap: "top" },
      { label: "X", x: 0, y: 0, color: "#ff4d5a", snap: "iso" },
    ],
    top: [
      { label: "X", x: 22, y: 0, color: "#ff4d5a", snap: "side" },
      { label: "Z", x: 0, y: 22, color: "#4c9dff", snap: "front" },
      { label: "Y", x: 0, y: 0, color: "#35df90", snap: "iso" },
    ],
  };

  const svg = $("vp-gizmo");
  svg.dataset.selectedNode = selectedNode || "";
  svg.classList.toggle("has-selection", Boolean(selectedNode));
  const list = axes[view] || axes.iso;
  const ns = "http://www.w3.org/2000/svg";
  svg.innerHTML = "";

  // Outer reticle ring
  const bg = document.createElementNS(ns, "circle");
  bg.setAttribute("cx", "0");
  bg.setAttribute("cy", "0");
  bg.setAttribute("r", "28");
  bg.setAttribute("fill", "rgba(10,11,16,0.58)");
  bg.setAttribute("stroke", "rgba(255,255,255,0.10)");
  bg.setAttribute("stroke-width", "1");
  bg.style.cursor = "pointer";
  bg.addEventListener("click", (e) => {
    e.stopPropagation();
    refresh("iso", currentState?.size);
  });
  svg.appendChild(bg);

  for (const a of list) {
    const g = document.createElementNS(ns, "g");
    g.setAttribute("class", "gizmo-hit");
    g.addEventListener("click", (e) => {
      e.stopPropagation();
      refresh(a.snap, currentState?.size);
    });

    if (a.x !== 0 || a.y !== 0) {
      const line = document.createElementNS(ns, "line");
      line.setAttribute("x1", "0");
      line.setAttribute("y1", "0");
      line.setAttribute("x2", String(a.x));
      line.setAttribute("y2", String(a.y));
      line.setAttribute("stroke", a.color);
      line.setAttribute("stroke-width", "2.2");
      line.setAttribute("stroke-linecap", "round");
      g.appendChild(line);

      const dot = document.createElementNS(ns, "circle");
      dot.setAttribute("cx", String(a.x));
      dot.setAttribute("cy", String(a.y));
      dot.setAttribute("r", "6.2");
      dot.setAttribute("fill", a.color);
      g.appendChild(dot);

      const txt = document.createElementNS(ns, "text");
      txt.setAttribute("x", String(a.x));
      txt.setAttribute("y", String(a.y + 2.8));
      txt.setAttribute("font-size", "7");
      txt.setAttribute("font-weight", "800");
      txt.setAttribute("font-family", "ui-monospace,Consolas,monospace");
      txt.setAttribute("text-anchor", "middle");
      txt.setAttribute("fill", "#08090c");
      txt.textContent = a.label;
      g.appendChild(txt);
    } else {
      const center = document.createElementNS(ns, "circle");
      center.setAttribute("cx", "0");
      center.setAttribute("cy", "0");
      center.setAttribute("r", "4.8");
      center.setAttribute("fill", a.color);
      center.setAttribute("opacity", "0.95");
      g.appendChild(center);
    }
    svg.appendChild(g);
  }
}

function renderSelectionGizmo(state: UiState) {
  const overlay = $("selection-gizmo");
  const projection = projectSelection(state.scene, selectedNode, state.view);
  const visible = Boolean(selectedNode && projection.visible);
  overlay.classList.toggle("hidden", !visible);
  overlay.dataset.selectedNode = visible ? selectedNode || "" : "";
  $("viewport").dataset.selectedNode = visible ? selectedNode || "" : "";
  if (!visible) return;
  overlay.style.left = `${projection.x}%`;
  overlay.style.top = `${projection.y}%`;
  $("selection-gizmo-name").textContent = selectedNode || "";
  const node = state.scene?.nodes.find((candidate) => candidate.name === selectedNode);
  $("selection-gizmo-meta").textContent = node ? fmtDims(node.world_aabb || node.aabb) : "";
}

function fmtCompact(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return String(n);
}

function fmtNum(n: number | undefined): string {
  if (typeof n !== "number") return "—";
  return Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/\.?0+$/, "");
}

function fmtDims(aabb: AabbData | null | undefined): string {
  if (!aabb) return "—";
  const dx = Math.abs(aabb.max[0] - aabb.min[0]);
  const dy = Math.abs(aabb.max[1] - aabb.min[1]);
  const dz = Math.abs(aabb.max[2] - aabb.min[2]);
  return `${fmtNum(dx)} × ${fmtNum(dy)} × ${fmtNum(dz)}`;
}

function setBusy(on: boolean, label?: string) {
  busy = on;
  $<HTMLButtonElement>("btn-refresh").disabled = on;
  $("header-progress").classList.toggle("on", on);
  $("status-led").classList.toggle("busy", on);
  if (on && label) {
    $("status-text").textContent = label;
  } else {
    $("status-text").textContent = currentState?.lastAction || "Ready";
  }
}

function setTab(tab: TabMode) {
  activeTab = tab;
  document.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
  $("pane-outliner").classList.toggle("hidden", tab !== "outliner");
  $("pane-props").classList.toggle("hidden", tab !== "props");
  $("pane-warnings").classList.toggle("hidden", tab !== "warnings");
  $("pane-snaps").classList.toggle("hidden", tab !== "snaps");
  $("pane-log").classList.toggle("hidden", tab !== "log");
}

function makeAxisRow(label: string, vec: Vec3Arr | undefined | null): HTMLElement {
  const wrap = document.createElement("div");
  const k = document.createElement("div");
  k.className = "axis-group-lbl";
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
    cell.className = `axis-cell ${cls}`;
    const tag = document.createElement("span");
    tag.className = "axis-tag";
    tag.textContent = name;
    const num = document.createElement("span");
    num.textContent = fmtNum(val);
    cell.append(tag, num);
    row.appendChild(cell);
  }
  wrap.appendChild(row);
  return wrap;
}

function makeMetricBox(label: string, value: string): HTMLElement {
  const box = document.createElement("div");
  box.className = "metric-box";
  box.innerHTML = `<div class="metric-lbl">${escapeHtml(label)}</div><div class="metric-val">${escapeHtml(value)}</div>`;
  return box;
}

function renderPropsPane(state: UiState) {
  const pane = $("pane-props");
  pane.innerHTML = "";
  const nodes = state.scene?.nodes ?? [];
  const node = nodes.find((n) => n.name === selectedNode) || null;

  if (node) {
    // Hero object card
    const heroCard = document.createElement("div");
    heroCard.className = "card";
    heroCard.innerHTML = `
      <div class="obj-hero">
        <div>
          <div class="obj-hero-name">${escapeHtml(node.name)}</div>
          <div class="obj-hero-sub">${escapeHtml(node.parent || "SCENE ROOT")}</div>
        </div>
        <span class="card-tag">${escapeHtml(fmtDims(node.world_aabb || node.aabb))} m</span>
      </div>
    `;
    const metrics = document.createElement("div");
    metrics.className = "metric-grid";
    metrics.append(
      makeMetricBox("Tris", fmtCompact(node.flags.triangles)),
      makeMetricBox("Verts", fmtCompact(node.flags.vertices)),
      makeMetricBox("Edges", fmtCompact(node.flags.edges)),
    );
    heroCard.appendChild(metrics);
    pane.appendChild(heroCard);

    // Bounds card
    const boundsCard = document.createElement("div");
    boundsCard.className = "card";
    boundsCard.innerHTML = `<div class="card-head"><span class="card-title">World Bounds</span><span class="card-tag">AABB</span></div>`;
    boundsCard.append(
      makeAxisRow("Minimum", node.world_aabb?.min ?? node.aabb.min),
      makeAxisRow("Maximum", node.world_aabb?.max ?? node.aabb.max),
    );
    pane.appendChild(boundsCard);

    // Topology health matrix
    const topoCard = document.createElement("div");
    topoCard.className = "card";
    topoCard.innerHTML = `<div class="card-head"><span class="card-title">Topology Integrity</span></div>`;
    const kv = document.createElement("div");
    kv.className = "prop-kv";
    for (const [k, v] of [
      ["Boundary edges", String(node.flags.boundary_edges)],
      ["Non-man edges", String(node.flags.non_manifold_edges)],
      ["Non-man verts", String(node.flags.non_manifold_vertices)],
    ]) {
      const ke = document.createElement("span");
      ke.className = "prop-k";
      ke.textContent = k;
      const ve = document.createElement("span");
      ve.className = "prop-v";
      ve.textContent = v;
      kv.append(ke, ve);
    }
    topoCard.appendChild(kv);

    const fg = document.createElement("div");
    fg.className = "flag-grid";
    for (const [label, ok] of [
      ["Watertight", node.flags.watertight],
      ["Oriented", node.flags.oriented],
      ["Manifold", node.flags.manifold],
    ] as const) {
      const tile = document.createElement("div");
      tile.className = `flag-tile${ok ? "" : " bad"}`;
      tile.textContent = ok ? label : `! ${label}`;
      fg.appendChild(tile);
    }
    topoCard.appendChild(fg);
    pane.appendChild(topoCard);
    appendEditorCards(pane, state, node);
    return;
  }

  // Scene overview card when no object selected
  const tris = state.summary?.total_tris ?? state.scene?.total_tris ?? 0;
  const maxTris = state.summary?.max_tris ?? state.scene?.max_tris ?? 200000;
  const objs = state.summary?.objects ?? nodes.length;
  const overlaps = state.scene?.overlaps?.length ?? 0;

  const sceneCard = document.createElement("div");
  sceneCard.className = "card";
  sceneCard.innerHTML = `<div class="card-head"><span class="card-title">Scene Telemetry</span><span class="card-tag">${escapeHtml(state.scene?.units ?? "m")}</span></div>`;
  const metrics = document.createElement("div");
  metrics.className = "metric-grid";
  metrics.append(
    makeMetricBox("Objects", String(objs)),
    makeMetricBox("Tris", fmtCompact(tris)),
    makeMetricBox("Overlaps", String(overlaps)),
  );
  sceneCard.appendChild(metrics);
  pane.appendChild(sceneCard);

  const metaCard = document.createElement("div");
  metaCard.className = "card";
  metaCard.innerHTML = `<div class="card-head"><span class="card-title">Kernel</span></div>`;
  const kv = document.createElement("div");
  kv.className = "prop-kv";
  for (const [k, v] of [
    ["Budget", `${tris} / ${maxTris}`],
    ["Utilization", `${maxTris > 0 ? ((tris / maxTris) * 100).toFixed(2) : "0"}%`],
    ["Schema", state.scene?.schema ?? "—"],
    ["Snapshots", String(state.snapshots.length)],
  ]) {
    const ke = document.createElement("span");
    ke.className = "prop-k";
    ke.textContent = k;
    const ve = document.createElement("span");
    ve.className = "prop-v";
    ve.textContent = v;
    kv.append(ke, ve);
  }
  metaCard.appendChild(kv);
  pane.appendChild(metaCard);

  const hint = document.createElement("div");
  hint.className = "empty-note";
  hint.textContent = "Select an object in Scene tab to inspect bounds & topology.";
  pane.appendChild(hint);
  appendEditorCards(pane, state, null);
}

function showEditorResult(kind: string, error: RpcErrorData | null, success: string | null) {
  const el = document.getElementById(`${kind}-editor-result`);
  if (!el) return;
  el.classList.remove("hidden", "error", "success");
  if (error) {
    el.classList.add("error");
    el.textContent = `${error.code}: ${error.message}`;
  } else if (success) {
    el.classList.add("success");
    el.textContent = success;
  } else {
    el.classList.add("hidden");
    el.textContent = "";
  }
}

async function submitMaterialEditor(target: string) {
  const params: Record<string, unknown> = { target, dir: currentState?.dir };
  const color = $<HTMLInputElement>("material-color").value.trim();
  if (color) params.color = color;
  for (const key of ["metallic", "roughness", "emission"]) {
    const raw = $<HTMLInputElement>(`material-${key}`).value.trim();
    if (!raw) continue;
    const value = Number(raw);
    if (!Number.isFinite(value)) {
      showEditorResult("material", { code: "invalid_params", message: `${key} must be a finite number` }, null);
      return;
    }
    params[key] = value;
  }
  showEditorResult("material", null, null);
  const result = await callStateTool("app_update_material", params, `Updating ${target} material...`);
  showEditorResult("material", result.error, result.error ? null : "Material applied through RPC");
}

async function submitLightEditor() {
  const params: Record<string, unknown> = { dir: currentState?.dir };
  const name = $<HTMLInputElement>("light-name").value.trim();
  const direction = $<HTMLInputElement>("light-direction").value.trim();
  const intensity = $<HTMLInputElement>("light-intensity").value.trim();
  const color = $<HTMLInputElement>("light-color").value.trim();
  const shadows = $<HTMLSelectElement>("light-shadows").value;
  if (name) params.name = name;
  if (direction) {
    const parsed = parseVec3Text(direction);
    if (!parsed) {
      showEditorResult("light", { code: "invalid_params", message: "direction must be finite x,y,z" }, null);
      return;
    }
    params.direction = parsed;
  }
  if (intensity) {
    const value = Number(intensity);
    if (!Number.isFinite(value)) {
      showEditorResult("light", { code: "invalid_params", message: "intensity must be a finite number" }, null);
      return;
    }
    params.intensity = value;
  }
  if (color) params.color = color;
  if (shadows) params.shadows = shadows === "on";
  showEditorResult("light", null, null);
  const result = await callStateTool("app_update_light", params, "Updating active light...");
  showEditorResult("light", result.error, result.error ? null : "Light applied through RPC");
}

function appendEditorCards(pane: HTMLElement, state: UiState, node: SceneNode | null) {
  if (node) {
    const material = document.createElement("div");
    material.className = "card editor-card";
    material.innerHTML = `
      <div class="card-head"><span class="card-title">Material · ${escapeHtml(node.name)}</span><span class="card-tag">RPC op</span></div>
      <form id="material-editor" class="editor-form" novalidate>
        <label>Base color<input id="material-color" type="text" placeholder="#rrggbb · unchanged" /></label>
        <div class="editor-grid">
          <label>Metallic<input id="material-metallic" type="number" min="0" max="1" step="any" placeholder="unchanged" /></label>
          <label>Roughness<input id="material-roughness" type="number" min="0" max="1" step="any" placeholder="unchanged" /></label>
          <label>Emission<input id="material-emission" type="number" min="0" step="any" placeholder="unchanged" /></label>
        </div>
        <button class="btn-primary" type="submit">Apply material</button>
        <div id="material-editor-result" class="editor-result hidden" role="alert"></div>
      </form>`;
    pane.appendChild(material);
    $("material-editor").addEventListener("submit", (event) => {
      event.preventDefault();
      void submitMaterialEditor(node.name);
    });
  }

  const light = document.createElement("div");
  light.className = "card editor-card";
  const direction = state.light?.direction?.join(",") || "-0.4,-0.8,-0.6";
  light.innerHTML = `
    <div class="card-head"><span class="card-title">Active Light</span><span class="card-tag">RPC light</span></div>
    <form id="light-editor" class="editor-form" novalidate>
      <div class="editor-grid">
        <label>Name<input id="light-name" type="text" placeholder="${escapeHtml(state.light?.name || "key")}" /></label>
        <label>Intensity<input id="light-intensity" type="number" min="0" step="any" placeholder="${escapeHtml(String(state.light?.intensity ?? "unchanged"))}" /></label>
      </div>
      <label>Direction<input id="light-direction" type="text" placeholder="${escapeHtml(direction)}" /></label>
      <div class="editor-grid">
        <label>Color<input id="light-color" type="text" placeholder="#rrggbb · unchanged" /></label>
        <label>Shadows<select id="light-shadows"><option value="">unchanged</option><option value="on">on</option><option value="off">off</option></select></label>
      </div>
      <button class="btn-primary" type="submit">Apply light</button>
      <div id="light-editor-result" class="editor-result hidden" role="alert"></div>
    </form>`;
  pane.appendChild(light);
  $("light-editor").addEventListener("submit", (event) => {
    event.preventDefault();
    void submitLightEditor();
  });
}

function renderOutliner(state: UiState) {
  const outliner = $("pane-outliner");
  outliner.innerHTML = "";
  const nodes = state.scene?.nodes ?? [];
  const totalTris = Math.max(1, state.summary?.total_tris ?? state.scene?.total_tris ?? 1);

  if (nodes.length >= 3) {
    const sw = document.createElement("div");
    sw.className = "search-wrap";
    sw.innerHTML = `<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/></svg>`;
    const input = document.createElement("input");
    input.className = "search-input";
    input.type = "text";
    input.placeholder = "filter objects...";
    input.value = outlinerFilter;
    input.addEventListener("input", () => {
      outlinerFilter = input.value;
      renderOutliner(state);
    });
    sw.appendChild(input);
    outliner.appendChild(sw);
    if (document.activeElement?.className !== "search-input" && outlinerFilter) {
      // Keep simple focus UX
    }
  }

  const q = outlinerFilter.trim().toLowerCase();
  const filtered = q ? nodes.filter((n) => n.name.toLowerCase().includes(q)) : nodes;

  if (filtered.length === 0) {
    const emptyNote = document.createElement("div");
    emptyNote.className = "empty-note";
    emptyNote.textContent = nodes.length === 0 ? "Scene is empty." : `No match for "${outlinerFilter}".`;
    outliner.appendChild(emptyNote);
    return;
  }

  for (const node of filtered) {
    const row = document.createElement("div");
    const isSelected = selectedNode === node.name;
    row.className = `tree-row${isSelected ? " selected" : ""}`;
    row.dataset.nodeName = node.name;
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", String(isSelected));
    row.tabIndex = 0;
    row.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 2L21 7V17L12 22L3 17V7L12 2Z"/><path d="M12 22V12M12 12L21 7M12 12L3 7"/></svg>`;

    const nameEl = document.createElement("span");
    nameEl.className = "tree-name";
    nameEl.textContent = node.name;

    const metaEl = document.createElement("span");
    metaEl.className = "tree-meta";
    metaEl.textContent = `${fmtCompact(node.flags.triangles)}t`;

    const pips = document.createElement("span");
    pips.className = "topo-pips";
    pips.title = `W:${node.flags.watertight ? "ok" : "no"} O:${node.flags.oriented ? "ok" : "no"} M:${node.flags.manifold ? "ok" : "no"}`;
    for (const ok of [node.flags.watertight, node.flags.oriented, node.flags.manifold]) {
      const pip = document.createElement("span");
      pip.className = `pip${ok ? "" : " bad"}`;
      pips.appendChild(pip);
    }

    const bar = document.createElement("div");
    bar.className = "tree-row-bar";
    bar.style.width = `${Math.max(4, Math.min(100, (node.flags.triangles / totalTris) * 100))}%`;

    row.append(nameEl, metaEl, pips, bar);
    row.addEventListener("click", () => {
      selectedNode = node.name;
      renderState(currentState);
    });
    row.addEventListener("dblclick", () => {
      selectedNode = node.name;
      renderState(currentState);
      setTab("props");
    });
    row.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      selectedNode = node.name;
      renderState(currentState);
      if (event.key === "Enter") setTab("props");
    });
    outliner.appendChild(row);
  }
}

function renderWarnings(state: UiState) {
  const pane = $("pane-warnings");
  pane.innerHTML = "";
  const warnings = state.warnings ?? [];
  $("cnt-warnings").textContent = String(warnings.length);
  if (warnings.length === 0) {
    const clean = document.createElement("div");
    clean.className = "empty-note warnings-clean";
    clean.textContent = "No inspect warnings. Topology and overlap checks are clean.";
    pane.appendChild(clean);
    return;
  }
  for (const warning of warnings) {
    const row = document.createElement("div");
    row.className = `warning-row ${warning.severity}`;
    row.dataset.kind = warning.kind;
    if (warning.node) {
      row.dataset.nodeName = warning.node;
      row.tabIndex = 0;
      row.setAttribute("role", "button");
    }
    const tag = document.createElement("span");
    tag.className = "warning-tag";
    tag.textContent = warning.kind;
    const message = document.createElement("span");
    message.className = "warning-message";
    message.textContent = warning.message;
    row.append(tag, message);
    const select = () => {
      if (!warning.node) return;
      selectedNode = warning.node;
      renderState(currentState);
    };
    row.addEventListener("click", select);
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        select();
      }
    });
    pane.appendChild(row);
  }
}

function updateTimelineFrameUi() {
  const slider = $<HTMLInputElement>("timeline-scrubber");
  const min = Number(slider.min || 0);
  const max = Number(slider.max || 0);
  currentFrame = clampFrame(currentFrame, min, max);
  slider.value = String(currentFrame);
  const progress = max > min ? ((currentFrame - min) / (max - min)) * 100 : 100;
  $("timeline").style.setProperty("--timeline-progress", `${progress}%`);
  $("timeline-frame").textContent = String(currentFrame);
}

function renderTimeline(state: UiState) {
  const tracks = state.tracks ?? [];
  const bounds = timelineBounds(tracks);
  const signature = JSON.stringify([
    state.dir,
    bounds,
    tracks.map((track) => [track.node, track.easing, track.loop_mode, track.keyframes.map((key) => key.frame)]),
  ]);
  if (signature !== timelineSignature) {
    timelineSignature = signature;
    currentFrame = clampFrame(currentFrame, bounds.min, bounds.max);
  }
  const slider = $<HTMLInputElement>("timeline-scrubber");
  slider.min = String(bounds.min);
  slider.max = String(bounds.max);
  slider.disabled = tracks.length === 0;
  updateTimelineFrameUi();
  $("timeline-range").textContent = tracks.length ? `${bounds.min} – ${bounds.max}` : "no keys";
  const keyCount = tracks.reduce((total, track) => total + track.keyframes.length, 0);
  $("timeline-count").textContent = `${tracks.length} tracks · ${keyCount} keys`;
  $("timeline-status").textContent = timelinePending
    ? `Rendering frame ${currentFrame}…`
    : tracks.length
      ? "Scrub to preview · saved scene unchanged"
      : "No animation tracks";
  const error = $("timeline-error");
  error.classList.toggle("hidden", !state.timelineError);
  error.textContent = state.timelineError || "";
  const marks = $("timeline-keys");
  marks.innerHTML = "";
  for (const track of tracks) {
    for (const key of track.keyframes) {
      const mark = document.createElement("span");
      mark.className = "timeline-key";
      mark.dataset.nodeName = track.node;
      const offset = bounds.max > bounds.min ? ((key.frame - bounds.min) / (bounds.max - bounds.min)) * 100 : 50;
      mark.style.left = `${offset}%`;
      mark.title = `${track.node} · frame ${key.frame} · ${track.easing} · ${track.loop_mode}`;
      marks.appendChild(mark);
    }
  }
}

function renderState(state: UiState | null | undefined) {
  if (!state) return;
  currentState = state;

  const nodes = state.scene?.nodes ?? [];
  if (selectedNode && !nodes.some((n) => n.name === selectedNode)) {
    selectedNode = null;
  }

  const dirParts = state.dir.split(/[\\/]/);
  $("dir-text").textContent = dirParts[dirParts.length - 1] || state.dir;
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
  $("hud-counts").textContent = `${objs} obj · ${fmtCompact(tris)} tris`;
  $("cnt-objs").textContent = String(objs);
  $("cnt-snaps").textContent = String(state.snapshots.length);
  $("status-text").textContent = state.lastAction || "Ready";

  renderGizmo(state.view);
  renderSelectionGizmo(state);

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
  const displayError = state.actionError || state.error;
  if (displayError) {
    errBanner.textContent = `${displayError.code}: ${displayError.message}`;
    errBanner.classList.remove("hidden");
  } else {
    errBanner.classList.add("hidden");
  }

  const overlaps = state.scene?.overlaps ?? [];
  const overlapBanner = $("overlap-banner");
  if (overlaps.length > 0) {
    overlapBanner.textContent = `OVERLAP  ${overlaps.map((o) => `${o.a} ↔ ${o.b}`).join("  ·  ")}`;
    overlapBanner.classList.remove("hidden");
  } else {
    overlapBanner.classList.add("hidden");
  }

  renderOutliner(state);
  renderPropsPane(state);
  renderWarnings(state);
  renderTimeline(state);

  // Snapshots timeline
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

  // Activity log
  const logPane = $("pane-log");
  logPane.innerHTML = "";
  const items = state.activity ?? [];
  if (items.length === 0) {
    const none = document.createElement("div");
    none.className = "empty-note";
    none.textContent = "Agent calls will stream here live.";
    logPane.appendChild(none);
  } else {
    for (const item of items) {
      const row = document.createElement("div");
      row.className = `log-row${item.ok ? "" : " fail"}`;
      const tag = document.createElement("span");
      tag.className = "log-tag";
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

async function callStateTool(name: string, args: Record<string, unknown>, label: string): Promise<ToolCallResult> {
  timelineSequence++;
  if (timelineTimer !== null) {
    window.clearTimeout(timelineTimer);
    timelineTimer = null;
  }
  timelinePending = false;
  if (busy) {
    return { state: null, error: { code: "busy", message: "Another studio call is already running" } };
  }
  setBusy(true, label);
  try {
    const res = await app.callServerTool({ name, arguments: args });
    if (res?.structuredContent) {
      const state = res.structuredContent as unknown as UiState;
      renderState(state);
      const error = state.actionError || (res.isError ? { code: "rpc", message: "RPC call failed" } : null);
      return { state, error };
    }
    return { state: null, error: { code: "invalid_response", message: "Studio tool returned no state" } };
  } catch (err) {
    const error = { code: "ui", message: String((err as Error)?.message || err) };
    const errBanner = $("error-banner");
    errBanner.textContent = `UI call failed: ${error.message}`;
    errBanner.classList.remove("hidden");
    return { state: null, error };
  } finally {
    setBusy(false);
  }
}

function scheduleFramePreview(frame: number, delay = 90) {
  if (!currentState) return;
  const slider = $<HTMLInputElement>("timeline-scrubber");
  currentFrame = clampFrame(frame, Number(slider.min), Number(slider.max));
  currentState.timelineError = null;
  currentState.actionError = null;
  updateTimelineFrameUi();
  const sequence = ++timelineSequence;
  if (timelineTimer !== null) window.clearTimeout(timelineTimer);
  timelineTimer = window.setTimeout(() => {
    timelineTimer = null;
    void requestFramePreview(sequence, currentFrame);
  }, delay);
}

async function requestFramePreview(sequence: number, frame: number) {
  if (sequence !== timelineSequence || !currentState) return;
  const state = currentState;
  timelinePending = true;
  renderTimeline(state);
  try {
    const res = await app.callServerTool({
      name: "app_preview_frame",
      arguments: { dir: state.dir, view: state.view, size: state.size, frame },
    });
    if (sequence !== timelineSequence) return;
    const preview = res?.structuredContent as unknown as FramePreviewState | null;
    if (!preview) throw new Error("Frame preview returned no state");
    if (res.isError || preview.actionError) {
      const error = preview.actionError || { code: "rpc", message: preview.previewError || "Frame preview failed" };
      state.actionError = error;
      state.timelineError = error.message;
    } else {
      state.previewDataUrl = preview.previewDataUrl;
      state.previewError = preview.previewError;
      state.light = preview.light;
      state.view = preview.view;
      state.size = preview.size;
      state.actionError = null;
      state.timelineError = null;
      state.lastAction = `Frame ${frame} preview · not saved`;
    }
    renderState(state);
  } catch (err) {
    if (sequence !== timelineSequence) return;
    const message = String((err as Error)?.message || err);
    state.actionError = { code: "ui", message };
    state.timelineError = message;
    renderState(state);
  } finally {
    if (sequence === timelineSequence) {
      timelinePending = false;
      renderTimeline(state);
    }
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

$("timeline-scrubber").addEventListener("input", () => {
  scheduleFramePreview(Number(($("timeline-scrubber") as HTMLInputElement).value), 90);
});
$("timeline-scrubber").addEventListener("change", () => {
  scheduleFramePreview(Number(($("timeline-scrubber") as HTMLInputElement).value), 0);
});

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
$("btn-toggle-dock").addEventListener("click", () => toggleDock());
$("btn-grid").addEventListener("click", () => cycleGrid());
$("btn-backdrop").addEventListener("click", () => cycleBackdrop());
$("btn-reset-cam").addEventListener("click", () => resetCamera());
$("vp-zoom").addEventListener("click", () => resetCamera());
$("btn-quick-snap").addEventListener("click", () => {
  const n = (currentState?.snapshots?.length ?? 0) + 1;
  saveSnapshot(`snap-${n}`);
  setTab("snaps");
});
$("btn-snap").addEventListener("click", () => saveSnapshot());
$("snap-name").addEventListener("keydown", (e) => {
  if (e.key === "Enter") saveSnapshot();
});

// Keyboard shortcuts (ignored inside inputs)
window.addEventListener("keydown", (e) => {
  const tag = (e.target as HTMLElement)?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === "1") refresh("iso", currentState?.size);
  else if (k === "2") refresh("front", currentState?.size);
  else if (k === "3") refresh("side", currentState?.size);
  else if (k === "4") refresh("top", currentState?.size);
  else if (k === "g") cycleGrid();
  else if (k === "b") cycleBackdrop();
  else if (k === "r") resetCamera();
  else if (k === "i") toggleDock();
  else if (k === "s") {
    const n = (currentState?.snapshots?.length ?? 0) + 1;
    saveSnapshot(`snap-${n}`);
    setTab("snaps");
  }
});

// Pan & zoom inside viewport
const vp = $("viewport");
vp.addEventListener("wheel", (e) => {
  e.preventDefault();
  const factor = e.deltaY < 0 ? 1.12 : 0.89;
  zoom = Math.max(0.4, Math.min(4.5, zoom * factor));
  applyStageTransform();
}, { passive: false });

vp.addEventListener("pointerdown", (e) => {
  if ((e.target as HTMLElement).closest("button, .vp-gizmo-wrap")) return;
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
  if ((e.target as HTMLElement).closest("button, .vp-gizmo-wrap")) return;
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
  timelineSequence++;
  if (timelineTimer !== null) {
    window.clearTimeout(timelineTimer);
    timelineTimer = null;
  }
  timelinePending = false;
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
