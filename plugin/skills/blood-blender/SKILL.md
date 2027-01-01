---
name: blood-blender
description: Open the live Blood Blender 3D Studio side-pane viewport and build, inspect, transform, render, snapshot, rollback, or export deterministic 3D scenes via the blood-blender_studio MCP server. Use when the user invokes /blood-blender or asks to model/preview/inspect 3D scenes in Blood Blender.
---

# Blood Blender Studio

When invoked (for example via `/blood-blender`), drive the live 3D scene through the `blood-blender_studio` MCP server so the user can watch every edit in the side pane.

## First step
Call `open_viewport` (`ServerName: "blood-blender_studio"`, `ToolName: "open_viewport"`, `Arguments: {}`) early so the **Blood Blender** Studio UI opens in the side pane.

## Available tools (`ServerName: "blood-blender_studio"`)
- `open_viewport` — open/refresh the side-pane studio (`{ dir?, view?, size? }`)
- `scene_new` — create or reset `scene.json` (`{ dir? }`)
- `scene_add` — add a primitive (`{ kind: "cube"|"sphere"|"cylinder"|"plane", name?, size?, radius?, height?, segments?, dir? }`)
- `scene_op` — modify a named object (`{ target, op: "transform"|"extrude"|"subdivide"|"bevel", pos?: "x,y,z", levels?, distance?, amount?, dir? }`)
- `scene_inspect` — return AABBs, world AABBs, topology flags (`watertight`/`oriented`/`manifold`), and pairwise overlap warnings
- `scene_render` — render `front`/`side`/`top`/`iso` PNG (`{ view?, out?, width?, height?, dir? }`)
- `scene_snapshot` / `scene_rollback` — save/list/restore named snapshots (`{ name, dir? }`)
- `scene_export` — export Wavefront OBJ with `f a/t/n` 1-based faces (`{ out?, dir? }`)

## Workflow
1. Open the viewport (`open_viewport`).
2. Perform requested edits (`scene_add`, `scene_op`, `scene_snapshot`, etc.). Every tool call automatically updates the live side pane.
3. Run `scene_inspect` when verifying placement, triangle budget (`total_tris / max_tris`), watertightness, or overlap warnings.
4. Keep changes concise and summarize the final object list, triangle count, any overlap warnings, and rendered/exported paths.
