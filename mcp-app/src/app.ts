import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";

type Vec3Arr = [number, number, number];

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
  view: "front" | "side" | "top" | "iso";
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
let busy = false;

function fmtVec(v: Vec3Arr | undefined | null): string {
  if (!v) return "—";
  return `[${v.join(", ")}]`;
}

function fmtCompact(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return String(n);
}

function setBusy(on: boolean, label?: string) {
  busy = on;
  const refreshBtn = $<HTMLButtonElement>("btn-refresh");
  refreshBtn.disabled = on;
  const action = $("hud-action");
  if (label) {
    action.textContent = label;
    action.classList.remove("hidden");
  } else if (!on && !currentState?.lastAction) {
    action.classList.add("hidden");
  }
}

function renderState(state: UiState | null | undefined) {
  if (!state) return;
  currentState = state;

  const dirPill = $("dir-pill");
  const parts = state.dir.split(/[\\/]/);
  dirPill.textContent = parts[parts.length - 1] || state.dir;
  dirPill.title = state.dir;

  const objs = state.summary?.objects ?? state.scene?.node_count ?? 0;
  const tris = state.summary?.total_tris ?? state.scene?.total_tris ?? 0;
  const maxTris = state.summary?.max_tris ?? state.scene?.max_tris ?? 200000;
  const pct = maxTris > 0 ? Math.min(100, (tris / maxTris) * 100) : 0;

  $("budget-text").textContent = `${fmtCompact(tris)} / ${fmtCompact(maxTris)}`;
  $("budget-fill").style.width = `${pct}%`;

  $("hud-view").textContent = `${state.view.toUpperCase()} · ${state.size}`;
  $("hud-counts").textContent = `${objs} obj · ${tris} tris`;

  const actionEl = $("hud-action");
  if (state.lastAction) {
    actionEl.textContent = state.lastAction;
    actionEl.classList.remove("hidden");
  } else {
    actionEl.classList.add("hidden");
  }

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
      empty.innerHTML = `<strong>Render unavailable</strong><span>${escapeHtml(state.previewError)}</span>`;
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
    const label = overlaps.map((p) => `${p.a} ↔ ${p.b}`).join(", ");
    overlapBanner.textContent = `Overlap warning: ${label}`;
    overlapBanner.classList.remove("hidden");
  } else {
    overlapBanner.classList.add("hidden");
  }

  const nodes = state.scene?.nodes ?? [];
  $("obj-count").textContent = String(nodes.length);
  const objList = $("obj-list");
  objList.innerHTML = "";

  if (nodes.length === 0) {
    const el = document.createElement("div");
    el.style.color = "var(--fg-2)";
    el.textContent = "No objects in scene.";
    objList.appendChild(el);
  } else {
    for (const node of nodes) {
      const card = document.createElement("div");
      const isSelected = selectedNode === node.name;
      card.className = `obj-card${isSelected ? " selected" : ""}`;
      card.addEventListener("click", () => {
        selectedNode = isSelected ? null : node.name;
        renderState(currentState);
      });

      const head = document.createElement("div");
      head.className = "obj-head";
      const nm = document.createElement("span");
      nm.textContent = node.name;
      const tr = document.createElement("span");
      tr.style.fontFamily = "var(--mono)";
      tr.style.fontSize = "10px";
      tr.style.color = "var(--fg-1)";
      tr.textContent = `${node.flags.triangles} tris`;
      head.append(nm, tr);
      card.appendChild(head);

      const stats = document.createElement("div");
      stats.className = "obj-stats";
      stats.textContent = `${node.flags.vertices}v · ${node.flags.edges}e${node.parent ? ` · parent: ${node.parent}` : ""}`;
      card.appendChild(stats);

      const badges = document.createElement("div");
      badges.className = "badges";
      for (const [label, ok] of [
        ["watertight", node.flags.watertight],
        ["oriented", node.flags.oriented],
        ["manifold", node.flags.manifold],
      ] as const) {
        const b = document.createElement("span");
        b.className = `badge${ok ? "" : " bad"}`;
        b.textContent = ok ? label : `not ${label}`;
        badges.appendChild(b);
      }
      card.appendChild(badges);

      if (isSelected) {
        const grid = document.createElement("div");
        grid.className = "detail-grid";
        const pairs: Array<[string, string]> = [
          ["local min", fmtVec(node.aabb?.min)],
          ["local max", fmtVec(node.aabb?.max)],
          ["world min", fmtVec(node.world_aabb?.min)],
          ["world max", fmtVec(node.world_aabb?.max)],
          ["boundary", String(node.flags.boundary_edges)],
          ["non-man e/v", `${node.flags.non_manifold_edges}/${node.flags.non_manifold_vertices}`],
        ];
        for (const [k, v] of pairs) {
          const ke = document.createElement("span");
          ke.textContent = k;
          const ve = document.createElement("span");
          ve.textContent = v;
          grid.append(ke, ve);
        }
        card.appendChild(grid);
      }

      objList.appendChild(card);
    }
  }

  const snapList = $("snap-list");
  snapList.innerHTML = "";
  if (state.snapshots.length === 0) {
    const emptySnap = document.createElement("span");
    emptySnap.style.color = "var(--fg-2)";
    emptySnap.style.fontSize = "10.5px";
    emptySnap.textContent = "None saved yet.";
    snapList.appendChild(emptySnap);
  } else {
    for (const snap of state.snapshots) {
      const btn = document.createElement("button");
      btn.textContent = `↺ ${snap}`;
      btn.title = `Rollback to snapshot "${snap}"`;
      btn.addEventListener("click", () => void rollbackSnapshot(snap));
      snapList.appendChild(btn);
    }
  }

  const actList = $("activity-list");
  actList.innerHTML = "";
  const items = state.activity ?? [];
  if (items.length === 0) {
    const none = document.createElement("span");
    none.style.color = "var(--fg-2)";
    none.textContent = "Waiting for tool calls...";
    actList.appendChild(none);
  } else {
    for (const item of items.slice(0, 6)) {
      const row = document.createElement("div");
      row.className = "act-item";
      const tag = document.createElement("span");
      tag.className = `act-tag${item.ok ? "" : " fail"}`;
      tag.textContent = item.action;
      const msg = document.createElement("span");
      msg.textContent = item.detail;
      row.append(tag, msg);
      actList.appendChild(row);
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

function saveSnapshot() {
  const input = $<HTMLInputElement>("snap-name");
  const name = input.value.trim();
  if (!name) return;
  input.value = "";
  void callStateTool("app_snapshot", { name, dir: currentState?.dir }, `Saving ${name}...`);
}

function rollbackSnapshot(name: string) {
  void callStateTool("app_rollback", { name, dir: currentState?.dir }, `Restoring ${name}...`);
}

document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((btn) => {
  btn.addEventListener("click", () => refresh(btn.dataset.view, currentState?.size));
});
document.querySelectorAll<HTMLButtonElement>("[data-size]").forEach((btn) => {
  btn.addEventListener("click", () => refresh(currentState?.view, Number(btn.dataset.size)));
});
$("btn-refresh").addEventListener("click", () => refresh());
$("btn-snap").addEventListener("click", () => saveSnapshot());
$("snap-name").addEventListener("keydown", (e) => {
  if (e.key === "Enter") saveSnapshot();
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
