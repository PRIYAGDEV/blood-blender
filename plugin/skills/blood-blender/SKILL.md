---
name: blood-blender
description: Open the live Blood Blender 3D Studio side-pane viewport and build, inspect, light, animate, import, export, or render deterministic 3D scenes via the blood-blender_studio MCP server. Use when the user invokes /blood-blender or asks to model/preview/inspect 3D scenes in Blood Blender.
---

# Blood Blender Studio (v0.18.0)

Drive deterministic headless 3D scenes through the `blood-blender_studio` MCP server. Only `open_viewport` opens the side-pane tab — all other scene tools update state quietly without opening extra tabs.

## First step
Call `open_viewport` (`ServerName: "blood-blender_studio"`, `ToolName: "open_viewport"`, `Arguments: {}`) once when you want the live **Blood Blender** Studio side pane visible.

## Available tools (`ServerName: "blood-blender_studio"`)

### Scene & Batch (Schema v10)
- `open_viewport` — open/refresh the single side-pane studio (`{ dir?, view?, size? }`)
- `scene_new` — create or reset `scene.json` (`{ dir? }`)
- `scene_create` — **1-call atomic scene build** (`{ objects?, materials?, lights?, particles?, camera?, settings?, units?, max_tris?, dir? }`)
- `scene_patch` — incremental upsert/remove (`{ objects?, materials?, lights?, particles?, camera?, settings?, remove_objects?, remove_materials?, remove_lights?, remove_particles?, dir? }`)
- `scene_diff` — diff current scene or explicit `{ before, after }`
- `scene_auto_layout` — `grid`, `align`, or `snap_to_ground` (`{ mode, columns?, gap?, axis?, align?, at?, ground?, objects?, dir? }`)
- `scene_undo` / `scene_redo` / `scene_history` — persistent undo/redo across calls (`.history.json`)

### Modeling, Materials & Lighting
- `scene_add` — add any primitive: `cube`, `sphere`, `cylinder`, `cone`, `pyramid`, `plane`, `capsule`, `lathe`, `torus`, `curve`, `text`, `metaball` with TRS (`pos`/`rot`/`scale`), PBR/refraction (`color`, `metallic`, `roughness`, `emission`, `alpha`, `transmission`, `ior`, `thickness`), and PNG textures (`texture`, `normal_texture`, `bump_texture`, `texture_repeat`, `texture_offset`, `normal_strength`, `bump_strength`)
- `scene_op` — `transform`, `extrude`, `solidify`, `subdivide`, `subsurface`, `decimate`, `knife`, `loopcut`, `bevel`, `material`, `color`, `boolean` (`union`/`difference`/`intersection`); `material` accepts the same PBR/refraction and PNG texture controls
- Curve input uses `points: "x,y,z;..."` and `radius`; text uses `text`, `size`, `depth`; metaballs use `balls: "x,y,z,radius;..."`, `segments`, `rings`, `resolution`
- Nested material records in `scene_create`/`scene_patch` accept `texture: { image, normal_image, bump_image, repeat, offset, normal_strength, bump_strength }`; image paths are relative to `dir`
- `scene_light` — set active directional light (`direction`, `intensity`/`energy`, `color`, `shadows`)

### Inspection, Rendering & Animation
- `scene_inspect` — AABBs, world AABBs, topology flags (`watertight`/`oriented`/`manifold`), and pairwise AABB overlap warnings
- `scene_render` — render PNG with `ssaa` (`1|2|4`), `shadows`, perspective/quality controls, deterministic post-tone-mapping `bloom_threshold` (0..1), `bloom_radius` (0..32), `bloom_intensity` (0..4), or opt-in `path_tracing` with `path_samples` (1..32), `path_seed`, `path_bounces` (1..6), `denoise`, and `dof_aperture`/`dof_focus_distance`
- `scene_perf_render` — render one still scene with deterministic independent-pixel tiles and optional BVH acceleration (`{ data: { tile_size?: 1..512, bvh?: boolean }, out?, width?, height?, ...render/path controls, dir? }`); defaults to 256×256, 64-pixel tiles, BVH on, and path tracing on, returns `tiles`/`node_tests`/`triangle_tests`, preserves identical PNG bytes across tile/BVH settings, is CPU-only, and rejects `motion_blur` (use `scene_render_frame` for temporal blur)
- `scene_sequence_render` — deterministic timeline rendering for current-scene/color/PNG clips with inclusive ranges, opacity and fade in/out; accepts `{ data: { fps, start, end, width, height, background?, clips: [{ name, kind, start, end, opacity?, fade_in?, fade_out?, color?, image? }] }, out?, view?, projection?, ssaa?, shadows?, dir? }` and writes numbered PNGs, raw silent AVI, and a scene-relative JSON manifest with fixed timeline cameras
- `scene_grease_render` — deterministic 2D stroke animation with normalized points, linear/smoothstep keys, round caps, stroke/key opacity, and transparent, solid-color, or current-scene backgrounds; accepts `{ data: { start, end, width, height, background?, scene?, strokes: [{ name, color?, width?, opacity?, easing?, keys: [{ frame, points, opacity? }] }] }, out?, view?, projection?, ssaa?, shadows?, dir? }` and writes numbered PNGs plus a scene-relative JSON manifest without mutating the scene
- `scene_render_layers` — one-call named object layers with `combined`/`depth`/`normal`/`emission`/`mask` PNGs and ordered `over`/`add` opacity compositing; accepts `{ data: { layers: [{ name, objects, passes }], composite?: [{ layer, opacity?, mode? }], background? }, out?, width?, height?, ssaa?, shadows?, view?, projection?, dir? }`, preserves full-scene cameras and cross-layer shadows, and is raster-only with a 16M-sample cap
- `scene_keyframe` — `set`, `list`, or `delete` animation keyframes with easing & loop modes
- `scene_render_frame` — render deterministic frame `N` of the scene animation, rig poses, physics, and particle ages, with optional bloom and the same path-tracing/DOF controls as `scene_render`, plus `motion_blur` and `motion_shutter` (0..1) for five-tap temporal accumulation; path effects require `path_tracing: true` and total primary work is capped at 4,000,000 samples
- `scene_rig` — `set` bones, `skin` vertex weights, `pose` bone keyframes, or `ik` deterministic two-bone IK; supports parented FK and normalized multi-weight skinning
- `scene_particle` — `set`, `list`, or `delete` a seeded emitter (`kind: point|sphere|box|surface`, `count`, `lifetime`, `velocity`, `gravity`, `size_min`/`size_max`, `materials`, `seed`); particles render as instanced spheres
- `scene_physics` — `body` configures fixed-24-fps semi-implicit Euler point-body ground physics (`mass`, `velocity`, `angular_velocity`, `gravity`, `restitution`, `fixed`); `cloth` configures deterministic Verlet cloth (`pinned`, `gravity`, `damping`, `stiffness`); `bake` writes inclusive `start..end` rigid-body transforms to linear keyframes and removes the live body to prevent double evaluation
- `scene_wave` — atomic feature-extension `set`/`list`/`delete`; `feature: "fog"` accepts `{ density: 0..4, start, end, anisotropy: -1..1, color }` for deterministic screen-space fog, `feature: "hair"` accepts `{ target, count: 1..256, length, radius, bend, segments: 1..16, sides: 3..8, seed, material? }` for seeded solid strand tubes, and `feature: "ocean"` accepts `{ size, resolution: 1..64, amplitude, choppiness, wind_speed, wind_direction, level, seed, color, metallic, roughness, emission, transmission }` for frame-evaluated wave grids. Generated geometry persists compactly and regenerates at load/render; fog is not participating media, hair is not dynamics, and ocean is not CFD. `feature: "geometry"` accepts `{ nodes: [{ id, op, inputs }], edges: [{ from, to, input }], output, material? }` with cube/sphere/cylinder/plane/torus/cone sources, transform/array/join/subdivide/subsurface/solidify/bevel/decimate ops, canonical JSON, and cycle/reference validation; it is not Blender's complete field/instancing ecosystem. `feature: "shader"` accepts `{ target, resolution: 1..256, nodes, edges, output }` with rgb/value/texcoord/noise/mix/math/principled nodes; color links bake deterministically to runtime UV textures while PBR channels remain constants, and delete restores the previous material. `feature: "sculpt"` applies one named `{ target, brush: draw|inflate|smooth|flatten|pinch, center, radius, strength, normal }` stroke with radial falloff and affected-count metadata; strokes never accumulate on load/render, and deleting the record does not revert mesh edits. `feature: "retopo"` accepts `{ target, resolution: 4..64, smooth: 0..1, ratio: 0.05..1, material?, offset? }` for source-preserving voxel remeshing with optional smoothing/decimation and source/output triangle counts; it is not edge-flow quad retopology and the decimator input cap is 4096 triangles. `feature: "paint"` accepts `{ target, material?, uv: [u,v,0], radius: >0..2, strength: 0..1, color, brush: circle|box|noise, seed, image, resolution: 4..256 }` for deterministic UV PNG painting; existing images load before each explicit stroke, pixels stay out of scene.json, and deleting a record or undoing scene history does not restore earlier PNG bytes. `feature: "hdri"` accepts `{ image: relative .hdr|.png, intensity: 0..16, rotation: -360..360 }` for one active image-based environment; Radiance flat/old-RLE/scanline-RLE and linear LDR PNG are supported, runtime L2 coefficients light diffuse/reflection/path miss rays, delete restores the prior legacy-lighting setting, and raster backgrounds remain solid

### Files & Snapshots
- `scene_import` — import OBJ, ASCII FBX, ASCII USDA/USD, or uncompressed little-endian BLEND classic `MVert`/`MLoop`/`MPoly` meshes (`{ path, name?, format?: obj|fbx|usd|usda|blend, dir? }`); binary FBX/USDC, compressed/big-endian BLEND, and newer attribute-only meshes return clean errors
- `scene_export` — export `obj`, `gltf`, `ply`, `stl`, `fbx`, or `usd`/`usda` (`{ out?, format?, dir? }`); FBX/USDA are deterministic world-space ASCII geometry with per-vertex normals and UVs
- `scene_asset_index` — recursively index `scene.json`/`.scene.json`, OBJ, FBX, USD/USDA, BLEND, and PNG files with relative paths, byte lengths, SHA-256, object/triangle or source-image metadata, and deterministic fixed-size thumbnails; accepts `{ data: { root?, out?, recursive?, width?, height? }, dir? }`, skips hidden files/symlinks/its own output, and never mutates scene or history
- `scene_collab` — local-file-only `publish`/`sync`/`status` collaboration (`{ data: { action, shared?, author?, operation?, base_revision? }, dir? }`); publish requires the current base revision, sync fast-forwards clean locals and preserves dirty conflicts under `.collab/conflicts`, status is read-only, history is never mutated, and conflicts use JSON error code `conflict`; no network listener is started
- `scene_plugin` — declarative local plugin lifecycle and invocation (`{ data: { action: install|list|enable|disable|remove|invoke, name?, manifest?, action_name?, input? }, dir? }`); manifests use schema 1 with explicit `scene.read`/`scene.write`/`render.write`/`collab.write` permissions, fixed RPC methods and params, and per-action input `allow` lists; installs are disabled by default, registry state is canonical `.plugins.json`, no native code loads, and denials use `permission_denied`
- `scene_snapshot` / `scene_rollback` — save/list/restore named snapshots

## Best-practice workflow
1. For multi-object scenes, prefer **`scene_create`** (1 atomic call) over dozens of `scene_add` calls.
2. Call `open_viewport` once to let the user inspect the live result.
3. Run `scene_inspect` to verify triangle budget, watertightness, and overlap warnings.
4. Use `scene_render` with `ssaa: 2` and `shadows: true` for crisp final previews.
5. For large still-scene path traces, use `scene_perf_render` with `bvh: true`; compare `triangle_tests` rather than assuming tile size changes total work, and keep `motion_blur` off.
