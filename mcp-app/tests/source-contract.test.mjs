import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const app = read("../src/app.ts");
const server = read("../server.mjs");
const serverState = read("../server-state.mjs");
const template = read("../src/template.html");

test("studio source exposes all Group F verification surfaces", () => {
  for (const id of [
    "timeline-scrubber",
    "timeline-keys",
    "timeline-error",
    "selection-gizmo",
    "selection-gizmo-name",
    "pane-warnings",
    "cnt-warnings",
  ]) {
    assert.ok(template.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.ok(app.includes("app_preview_frame"));
  assert.ok(app.includes("app_update_material"));
  assert.ok(app.includes("app_update_light"));
  assert.ok(app.includes("renderSelectionGizmo"));
  assert.ok(app.includes("renderWarnings"));
  assert.ok(app.includes("material-editor-result"));
  assert.ok(app.includes("light-editor-result"));
});

test("mutations and previews stay on existing kernel RPC methods", () => {
  assert.ok(server.includes('"app_preview_frame"'));
  assert.ok(server.includes('"app_update_material"'));
  assert.ok(server.includes('"app_update_light"'));
  assert.ok(server.includes('client.call(dir, request.method'));
  assert.ok(server.includes('res = await client.call(targetDir, "op", params)'));
  assert.ok(server.includes('res = await client.call(targetDir, "light", params)'));
  assert.ok(serverState.includes('client.call(dir, "keyframe_list"'));
  assert.ok(app.includes('name: "app_preview_frame"'));
});

test("browser and server sources contain no direct scene file writes", () => {
  assert.doesNotMatch(app, /node:fs|writeFileSync|appendFileSync|scene\.json\s*[,)]/);
  assert.doesNotMatch(server, /writeFileSync|appendFileSync/);
  assert.doesNotMatch(server, /writeFileSync\([^\n]*scene\.json/);
});
