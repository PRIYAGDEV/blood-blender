# blood-blender

A headless, deterministic 3D modelling and scene kernel written in [Blood](https://github.com/anomalyco/blood) 0.0.28. It is driven entirely by a command line interface and by newline-delimited JSON-RPC 2.0, so an AI agent can build, inspect, render and export scenes without a GUI.

Everything is deterministic: the same commands produce byte-identical JSON, PNG, OBJ, glTF, PLY, STL, ASCII FBX and USDA output. There is no GUI, no FFI and no GPU — rendering uses a pure-CPU software rasterizer and an opt-in fixed-seed path tracer.

Blood itself is pre-alpha with no backward compatibility before 1.0. This project pins compiler version 0.0.28.

## One-command install 

Install the prebuilt `blender.exe`, the live side-pane **Blood Blender Studio** UI, and the **`/blood-blender`** slash command in a single command (Windows PowerShell, requires Node.js 18+):

```powershell
irm https://raw.githubusercontent.com/PRIYAGDEV/blood-blender/main/install.ps1 | iex
```

Then type **`/blood-blender`** in chat (or open **Blood Blender** from the side pane **+** menu / sidebar). Restart Antigravity once if `/blood-blender` doesn't appear in autocomplete immediately.

## Getting started from scratch

`blender.exe` is compiled 100% from [Blood](https://github.com/anomalyco/blood) source to a native Windows x86-64 executable via LLVM/Clang and `lld-link` (no Python, no C/C++ wrapper, no FFI).

### Option A: Download a prebuilt binary

Download `blender.exe` from the [GitHub Releases](https://github.com/PRIYAGDEV/blood-blender/releases) page (when available for your platform) and run it directly.

### Option B: Build from source

1. **Install Blood 0.0.28** — follow the [official Blood install guide](https://github.com/anomalyco/blood) (on Windows, see `docs/windows-bootstrap.md` or run `install.ps1`), reopen your terminal, and verify `blood --version`.
2. **Install LLVM/Clang 16+** (with `lld-link`) and MSVC Build Tools + Windows SDK:
   ```powershell
   winget install LLVM.LLVM --source winget
   ```
   If `clang` is not on `PATH`, point Blood at it:
   ```powershell
   $env:BLOOD_CC = "$env:LOCALAPPDATA\Programs\LLVM\bin\clang.exe"
   ```
3. **Clone, test, and build:**
   ```powershell
   git clone https://github.com/PRIYAGDEV/blood-blender
   cd blood-blender
   blood check
   blood test      # 580 tests
   blood build     # produces blender.exe
   ```

Dependencies (currently `image`) resolve automatically from `package.lock`.

## Quickstart

```powershell
.\blender.exe new --dir . --json
.\blender.exe add cube --name cube1 --size 2 --dir . --json
.\blender.exe add cylinder --name cyl1 --radius 0.8 --height 3 --dir . --json
.\blender.exe add cone --name cone1 --radius 0.8 --height 2 --color "#ff8800" --dir . --json
.\blender.exe add pyramid --name pyramid1 --size 2 --height 3 --color "#66ccff" --dir . --json
.\blender.exe add capsule --name capsule1 --radius 0.65 --height 1.4 --segments 24 --rings 6 --dir . --json
.\blender.exe add torus --name ring1 --major-radius 1.5 --minor-radius 0.5 --color=#ff8800 --dir . --json
.\blender.exe add lathe --name lathe1 --profile "0,-1;1,-1;1,1;0,1" --segments 24 --dir . --json
.\blender.exe op cube1 transform pos=1,0,0 --dir . --json
.\blender.exe op cube1 subdivide levels=1 --dir . --json
.\blender.exe add cube --name metal --color "#cc3333" --metallic 0.9 --roughness 0.16 --emission 0.02 --dir . --json
.\blender.exe op metal material --roughness 0.3 --emission 0.1 --dir . --json
.\blender.exe op metal material --texture albedo.png --normal_texture normal.png --bump_texture bump.png --texture_repeat 2,2,1 --texture_offset 0,0,0 --normal_strength 0.8 --bump_strength 0.6 --dir . --json
.\blender.exe add sphere --name glass --radius 1.2 --color '#ffffff' --roughness 0.05 --transmission 0.92 --ior 1.45 --thickness 0.9 --dir . --json
.\blender.exe light --name key --direction=-0.5,-1,-0.25 --intensity 1.7 --color "#fff2df" --shadows on --dir . --json
.\blender.exe inspect --dir . --json
.\blender.exe render --view iso --out iso.png --ssaa 2 --shadows on --dir . --json
.\blender.exe keyframe set cube1 0 --pos=0,0,0 --dir . --json
.\blender.exe keyframe set cube1 24 --pos=3,0,0 --easing smoothstep --loop pingpong --dir . --json
.\blender.exe render-frame 12 --out frame-12.png --ssaa 2 --dir . --json
.\blender.exe render-frame 12 --out path-12.png --path_tracing on --path_samples 16 --path_seed 42 --path_bounces 3 --denoise on --motion_blur on --motion_shutter 0.5 --dof_aperture 0.08 --dof_focus_distance 5 --dir . --json
.\blender.exe perf-render --data '{"tile_size":64,"bvh":true}' --out perf.png --width 256 --height 256 --path_samples 8 --path_seed 42 --path_bounces 3 --denoise on --dir . --json
.\blender.exe particle set sparks --kind surface --target cube1 --count 64 --lifetime 48 --velocity 0,1.2,0 --gravity on --size_min 0.04 --size_max 0.12 --seed 42 --dir . --json
.\blender.exe wave fog set --name main --density 1.1 --start 0 --end 1.2 --anisotropy 0.35 --color '#8ea9c2' --dir . --json
.\blender.exe wave hair set --name fur --target cube1 --count 96 --length 0.75 --radius 0.018 --bend 0.45 --segments 5 --sides 4 --seed 42 --dir . --json
.\blender.exe wave ocean set --name ocean --size 12 --resolution 32 --amplitude 0.35 --choppiness 0.8 --wind_speed 1.4 --wind_direction 45 --seed 42 --dir . --json
.\blender.exe wave paint set --name color --target cube1 --uv 0.5,0.5,0 --radius 0.25 --strength 0.8 --color '#ff6038' --brush circle --image cube1-paint.png --resolution 64 --dir . --json
.\blender.exe wave hdri set --name studio --image studio.hdr --intensity 1.2 --rotation 25 --dir . --json
.\blender.exe render-layers --data '{"layers":[{"name":"hero","objects":["cube1"],"passes":["combined","depth","normal","mask"]}],"composite":[{"layer":"hero"}],"background":"#101820"}' --out layers --dir . --json
.\blender.exe sequence-render --data '{"fps":24,"start":0,"end":23,"width":256,"height":192,"clips":[{"name":"scene","kind":"scene","start":0,"end":23},{"name":"fade","kind":"color","color":"#ff6038","start":0,"end":23,"opacity":0.2,"fade_in":6,"fade_out":6}]}' --out sequence --dir . --json
.\blender.exe grease-render --data '{"start":0,"end":23,"width":256,"height":192,"scene":true,"strokes":[{"name":"orbit","color":"#00e5ff","width":2.4,"easing":"smoothstep","keys":[{"frame":0,"points":[[0.1,0.5],[0.5,0.2],[0.9,0.5]]},{"frame":23,"points":[[0.1,0.5],[0.5,0.8],[0.9,0.5]]}]}]}' --out grease --dir . --json
.\blender.exe asset-index --data '{"root":".","out":"asset-browser","recursive":true,"width":128,"height":128}' --dir . --json
.\blender.exe collab --data '{"action":"publish","shared":"../shared","author":"alice","operation":"op-001","base_revision":0}' --dir . --json
.\blender.exe collab --data '{"action":"sync","shared":"../shared","author":"bob"}' --dir ../bob --json
.\blender.exe plugin --data '{"action":"install","manifest":"plugin-manifest.json"}' --dir . --json
.\blender.exe plugin --data '{"action":"enable","name":"studio-helpers"}' --dir . --json
.\blender.exe plugin --data '{"action":"invoke","name":"studio-helpers","action_name":"render","input":{"out":"plugin.png"}}' --dir . --json
.\blender.exe physics body cube1 --mass 2 --velocity 0.8,-1.5,0 --angular_velocity 0,0,35 --gravity on --restitution 0.55 --dir . --json
.\blender.exe physics cloth cube1 --pinned 0,1,2 --gravity on --damping 0.96 --stiffness 0.65 --dir . --json
.\blender.exe physics bake cube1 --start 0 --end 48 --dir . --json
.\blender.exe import quad.obj --name quad --dir . --json
.\blender.exe import scene.ply --name imported-ply --format ply --dir . --json
.\blender.exe import scene.stl --name imported-stl --format stl --dir . --json
.\blender.exe import scene.gltf --name imported-gltf --format gltf --dir . --json
.\blender.exe export --out out.obj --dir . --json
.\blender.exe export --out scene.gltf --dir . --json
.\blender.exe export --out scene.ply --dir . --json
.\blender.exe export --out scene.stl --dir . --json
.\blender.exe export --out scene.fbx --format fbx --dir . --json
.\blender.exe export --out scene.usda --format usda --dir . --json
.\blender.exe import scene.fbx --name imported-fbx --format fbx --dir . --json
.\blender.exe import scene.usda --name imported-usd --format usda --dir . --json
.\blender.exe import mesh.blend --name imported-blend --format blend --dir . --json
.\blender.exe export --out forced.obj --format ply --dir . --json
```

`inspect` reports each object's AABB, world AABB, vertex/triangle counts, watertight/oriented/manifold flags, and pairwise AABB overlaps. It also emits stable agent `warnings` codes (`empty_scene`, `over_triangle_budget`, `not_watertight`, `non_manifold`, `not_oriented`, `unknown_material`, `transparent_material`) with the offending node name, in fixed order, so an agent can act on the first warning without re-deriving it from raw flags; a clean scene reports `"warnings":[]`.

Missing `--dir` directories and missing parent directories for `--out` are created automatically. Scene writes use a temporary file and rename; nested paths such as `--dir builds/scene/a --out builds/scene/renders/iso.png` work without a separate `mkdir` step.

## JSON-RPC

`serve` reads one JSON-RPC 2.0 request per line on stdin and writes one response per line on stdout. Methods mirror the CLI verbs.

```powershell
'{"jsonrpc":"2.0","id":1,"method":"add","params":{"kind":"cube","name":"box","size":2}}',
'{"jsonrpc":"2.0","id":2,"method":"inspect","params":{}}' | .\blender.exe serve --dir .
```

Each `result` is the same envelope the CLI prints. Errors use the standard codes: `-32700` parse error, `-32600` invalid request, `-32601` method not found, `-32602` invalid params. Notifications (no `id`) are executed but not answered.

## Agent batch API (scene schema v10)

Group A batch methods, Group B look controls, Group C geometry operations, Group D file formats and Group E motion controls are available over the same newline-delimited JSON-RPC transport. `create_scene` replaces the whole scene in one atomic validated call; no file or history is changed when any object, material, light, camera, parent reference, or budget check fails.

```powershell
'{"jsonrpc":"2.0","id":1,"method":"create_scene","params":{"materials":[{"name":"red","base_color":"#ff0000","metallic":0.1,"roughness":0.4}],"lights":[{"name":"sun","kind":"directional","direction":[0,-1,0],"energy":2}],"camera":{"pos":[6,4,6],"target":[0,0,0],"fov_deg":45},"objects":[{"name":"box","kind":"cube","size":2,"material":"red","pos":[0,1,0]}]}}',
'{"jsonrpc":"2.0","id":2,"method":"auto_layout","params":{"mode":"grid","columns":2,"gap":1,"ground":0}}',
'{"jsonrpc":"2.0","id":3,"method":"render","params":{"view":"iso","out":"renders/iso.png"}}' | .\blender.exe serve --dir builds/demo
```

| Method | Behavior |
|---|---|
| `create_scene` | Build `objects` (or `nodes`), `materials`, `lights`, and `camera` together. Objects support all primitives, TRS, parent and named-material references. |
| `scene_patch` | Upsert partial objects/materials/lights and update `units`, `max_tris`, or `camera`. `remove_objects`, `remove_materials`, and `remove_lights` accept name arrays. Unspecified fields are preserved. |
| `scene_diff` | Compare the current scene with `scene`/`other`, or compare explicit `before` and `after` documents. Returns stable added/removed/changed name lists. |
| `auto_layout` | `grid` (AABB spacing, automatic columns when `columns:0`), `align` (`x`/`y`/`z`, `min`/`center`/`max`, optional `at`), and `snap_to_ground`. Optional `objects` selects root nodes; default is every root node in insertion order. |
| `undo` / `redo` | Restore exact prior scene bytes. New mutations clear the redo branch. |
| `history` | Return current undo/redo counts. |

Undo/redo covers batch calls and existing `new`, `add`, `op`, `import`, `keyframe set`/`delete`, `particle set`/`delete`, `rig set`/`skin`/`pose`, `physics body`/`cloth`/`bake`, `light`, and `rollback` mutations. History persists at `<dir>/.history.json`, keeps 32 undo states, and works across separate CLI/RPC invocations. Scene JSON now writes `schema_version: 10`; legacy v1 through v9 documents load with defaults for newer fields, including an empty particle-emitter list, disabled bloom, no image-texture mapping, disabled refraction, empty rig/pose tracks, and no physics simulators. Future schema versions are rejected with a JSON error.

Material `base_color` and object `color` accept `#rrggbb` or `rrggbb`. Named materials persist `metallic`, `roughness`, `emission`, `alpha`, `transmission`, `ior`, and `thickness`; lights persist kind/position/direction/color/energy, and the scene persists its camera. Scene schema remains backward compatible at version 10: legacy scene and light records still load, and a missing light `shadows` field defaults to `true`.

## Lighting, materials and anti-aliasing

The first directional light in insertion order is active. If a scene has no directional light, rendering uses a backward-compatible default: direction `(-0.4,-0.8,-0.6)`, intensity `1.0`, white color, and shadows enabled. Point, spot and ambient lights also affect the software renderer: point/spot lights attenuate as `energy / (1 + 0.1 * distance^2)`, spot lights add a fixed smooth cone (full inside 30 degrees, zero outside 45 degrees) around their direction, and ambient lights add flat coloured fill. Extra lights cast no shadows; only the active directional light does.

Set the active light through CLI or RPC:

```powershell
.\blender.exe light --name key --direction=-0.5,-1,-0.25 --intensity 1.7 --shadows on --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"light","params":{"name":"key","direction":[-0.5,-1,-0.25],"intensity":1.7,"shadows":true}}' | .\blender.exe serve --dir .
```

CLI and RPC `light` accept `intensity` or its `energy` alias. Light records in `create_scene` and `scene_patch` accept both names too. Directions must be finite and non-zero; intensity must be finite and non-negative. Invalid requests return a JSON error without changing the scene or history.

`add` and `op <target> material` accept `--metallic`, `--roughness`, `--emission`, and `--alpha`; the same fields are accepted by RPC `add`/`op`, object entries in `create_scene`/`scene_patch`, and named material records. Metallic and roughness are in `0..1`; emission is non-negative. Unspecified fields in a named-material patch are preserved. Legacy color-only edits on objects without a named material keep their original behavior.

The CPU shader combines directional diffuse lighting, ambient/depth tint, Blinn specular highlights, and emission. Metallic reduces diffuse response and tints specular reflection with the base color; roughness changes highlight width and intensity; emission is self-lit and independent of light intensity and shadows. Truecolor base and light colors are supported. Emission does not add bloom. Material `alpha` (0..1, settable via `--alpha` on `add`/`op material`, RPC, and named materials) renders as deterministic transparency: opaque nodes draw first with depth writes, then transparent nodes blend back-to-front by node depth without writing depth, so geometry behind them stays visible and repeat renders are byte-identical.

Shadows are deterministic hard ray/triangle tests on the CPU, not soft shadow mapping. They are enabled by default and can be controlled per light with `shadows` and per render with `shadows`. Render supersampling accepts `ssaa: 1`, `2`, or `4` (CLI `--ssaa 1|2|4`), with default `2`; requested output dimensions never change. The renderer caps work at 33,554,432 samples and 2048×2048 output, returning a JSON error instead of crashing when a request exceeds those limits. Render responses report the active light, `ssaa`, and `shadows` values.

```powershell
.\blender.exe render --view iso --out look.png --width 512 --height 512 --ssaa 2 --shadows on --dir . --json
'{"jsonrpc":"2.0","id":2,"method":"render","params":{"view":"iso","out":"look.png","width":512,"height":512,"ssaa":2,"shadows":true}}' | .\blender.exe serve --dir .
```

## Capsule, lathe and boolean geometry

`capsule` and `lathe` work through CLI `add`, RPC `add`, and object entries in `create_scene`/`scene_patch`.

```powershell
.\blender.exe add capsule --name cap --radius 0.65 --height 1.4 --segments 24 --rings 6 --dir . --json
.\blender.exe add lathe --name vase --profile "0,0;0.8,0;1,0.4;0.75,1.2;0,2" --segments 32 --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"add","params":{"kind":"lathe","name":"vase","profile":[[0,0],[0.8,0],[1,0.4],[0.75,1.2],[0,2]],"segments":32}}' | .\blender.exe serve --dir .
```

Capsule `height` is the cylindrical midsection length, so total height is `height + 2*radius`; `rings` is the latitude-band count per hemisphere. It has analytic normals and exact counts: `vertices = 2 + 2*segments*rings`, `triangles = 4*segments*rings`. The default is 24 segments and 6 rings per hemisphere.

Lathe profiles contain at least two `[radius,y]` points, with no identical consecutive pair. Every value must be finite, every radius must be `>= 0`, and at least one radius must be positive. CLI uses `profile=r,y;r,y;...`; RPC accepts an array such as `[[0,0],[1,0],[1,2],[0,2]]`. Axis points become single shared pole vertices. A profile that starts and ends on the axis produces a closed solid; otherwise `inspect` reports the actual open `boundary_edges`, `watertight: false`, and `manifold: false` instead of hiding the boundary.

Boolean operations replace only the target mesh and preserve its name, parent, transform, named material and material id. The other object is transformed into target-local space and remains in the scene. Each successful operation is one undoable history mutation.

```powershell
.\blender.exe add cube --name left --size 2 --dir . --json
.\blender.exe add cube --name right --size 2 --pos 0.5,0,0 --dir . --json
.\blender.exe op left boolean mode=union with=right resolution=12 --dir . --json
'{"jsonrpc":"2.0","id":2,"method":"op","params":{"target":"left","op":"boolean","mode":"difference","with":"right","resolution":12}}' | .\blender.exe serve --dir .
```

`mode` accepts `union`, `difference`, or `intersection`; `resolution` defaults to 16 and is clamped to 4..128 by the voxel remesher. Cell count, output triangles and total scene triangles are budget-checked. Unknown modes, missing operands, using the same object twice, invalid resolutions and over-budget requests return clean JSON errors without changing scene or history. `inspect` computes watertight/oriented/manifold flags and boundary counts from the resulting mesh.

## File formats

### OBJ import

`import` reads a Wavefront OBJ and adds one object in a single undoable mutation. CLI accepts a positional path or `--file`; RPC accepts `path` (or `file`) and an optional `name`. The default object name is the file basename without its extension. Input and output paths follow the existing process-working-directory convention; `--dir` selects the scene directory.

```powershell
.\blender.exe import quad.obj --name quad --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"import","params":{"path":"quad.obj","name":"quad"}}' | .\blender.exe serve --dir .
```

The parser supports `v`, `vt`, `vn` and `f`, including `v/vt/vn`, `v//vn`, polygon fan triangulation, inline comments and positive or negative indices. Distinct `(position, texture, normal)` tuples are welded in first-use order so independent OBJ indices are preserved. Missing UVs default to zero and missing normals are computed; supplied normals are preserved and normalized. Missing files, invalid UTF-8, malformed records, bad indices and degenerate faces return clean JSON errors without changing scene or history.

### PLY and STL import

`import` accepts ASCII PLY 1.0 and ASCII or binary STL through CLI, JSON-RPC, and MCP `scene_import`. Explicit `--format ply|stl` overrides extension detection. PLY supports scalar vertex properties, optional normals/UVs, and polygon `vertex_indices` lists with deterministic fan triangulation. STL preserves facet order and supports the standard 84-byte binary header plus 50-byte facet records. Inputs are capped at 64MiB, 1,000,000 vertices, and the scene triangle budget; malformed UTF-8, truncated records, invalid indices, degenerate faces, and unsupported binary PLY return clean JSON errors without changing scene or history.

```powershell
.\blender.exe import scene.ply --name imported-ply --format ply --dir . --json
.\blender.exe import scene.stl --name imported-stl --format stl --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"import","params":{"path":"scene.stl","name":"imported-stl","format":"stl"}}' | .\blender.exe serve --dir .
```

Re-importing blood-blender's own nonempty PLY or ASCII STL export and exporting again produces byte-identical files. Binary STL imports deterministically but re-exports as the existing deterministic ASCII STL representation. Binary PLY remains unsupported.

### glTF, PLY and STL import and export

`import --format gltf` reads glTF 2.0 JSON with embedded base64 buffers through CLI, JSON-RPC, and MCP. It supports scene-node ordering, float positions/normals/UVs, tightly packed or strided accessors, unsigned byte/short/int indices, nonindexed triangles, and shared base-color/alpha/metallic/roughness materials. Multi-node imports preserve names when `--name ""` is explicit; otherwise the existing import-name prefix rules apply. Shared materials are deduplicated in `scene.json` without changing re-export order. External buffers, GLB, sparse accessors, node transforms/hierarchies, multiple primitives per mesh, and non-triangle modes return explicit clean errors. Inputs are capped at 64MiB and the existing vertex/triangle budgets, and every failure is atomic.

```powershell
.\blender.exe import scene.gltf --name imported-gltf --format gltf --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"import","params":{"path":"scene.gltf","name":"imported-gltf","format":"gltf"}}' | .\blender.exe serve --dir .
```

Re-importing blood-blender's own nonempty glTF export with an explicit empty name and exporting again produces byte-identical JSON, including node order, geometry, UVs, and PBR factors. `export --format gltf` writes deterministic glTF 2.0 JSON with one embedded base64 buffer. Positions, normals, and UVs are little-endian float32, indices are little-endian uint32, and accessors include position bounds. Geometry is flattened into world space in node order, and each primitive references a material `baseColorFactor`, `metallicFactor`, and `roughnessFactor` resolved from the node's named or legacy material. Empty geometry nodes are skipped. No external `.bin` file or network access is needed.

`export --format ply` writes deterministic ASCII PLY with `vertex` and `face` elements, world-space positions and cumulative face indices across nodes.

```powershell
.\blender.exe export --out scene.gltf --dir . --json
.\blender.exe export --out scene.ply --dir . --json
.\blender.exe export --out forced.obj --format ply --dir . --json
'{"jsonrpc":"2.0","id":2,"method":"export","params":{"out":"scene.gltf","format":"gltf"}}' | .\blender.exe serve --dir .
```

An explicit `--format` (`obj`, `gltf`, `ply`, `stl`, `fbx`, `usd` or `usda`) always wins, even when it conflicts with the output extension. Without it, `.gltf`, `.ply`, `.stl`, `.fbx`, `.usd` and `.usda` select those formats case-insensitively; `.obj`, unknown extensions and missing extensions default to OBJ for backward compatibility. Export responses include the resolved `format`. Repeating an export from the same scene produces byte-identical files.

### ASCII FBX, USDA and BLEND interoperability

`import` detects `.fbx`, `.usd`, `.usda`, and `.blend` extensions; `--format obj|fbx|usd|usda|blend` overrides detection. RPC accepts the same `format` field and MCP exposes it on `scene_import`. Imports are atomic and undoable. A single imported mesh uses the requested name; multiple meshes use `name-mesh` suffixes in file order. `export` accepts `fbx`, `usd`, and `usda`, with `.fbx`, `.usd`, and `.usda` extension detection.

```powershell
.\blender.exe export --out scene.fbx --format fbx --dir . --json
.\blender.exe export --out scene.usda --format usda --dir . --json
.\blender.exe import scene.fbx --name imported --format fbx --dir . --json
.\blender.exe import scene.usda --name imported --format usda --dir . --json
.\blender.exe import mesh.blend --name imported --format blend --dir . --json
```

**FBX ASCII 7.4** writes one `Geometry` and `Model` per scene node plus deterministic connections. Positions and normals are baked into world space; per-vertex normals and UVs are preserved. The importer accepts FBX polygon-end markers and fan-triangulates polygons. **USDA** writes deterministic `def Mesh` records with polygon counts, indices, points, normals, and `primvars:st`; the importer fan-triangulates arbitrary polygon counts. Reimporting and re-exporting blood-blender's own FBX/USDA output produces identical bytes. Materials, animation, rigs, and per-corner UV/normal mappings are not preserved; unsupported mappings are recomputed or zero-filled deterministically. Binary FBX and USDC inputs return explicit `invalid_params` errors asking for ASCII conversion.

**BLEND reading** supports uncompressed, little-endian files with classic DNA `Mesh`/`MVert`/`MLoop`/`MPoly` records. It resolves block pointers, reads mesh-local float32 vertices and polygon loops, recovers mesh names from `ID`, and triangulates polygons. Object transforms, materials, and UV layers are not applied; imported UVs are zero and normals are recomputed. Newer attribute-only meshes, gzip compression, big-endian files, malformed DNA, invalid pointers, and out-of-range indices return clean JSON errors. Safety limits are 256 MiB per file, 10,000,000 metadata/mesh elements, and the existing 200,000-triangle mesh budget.

### Milestone 9 proof

![FBX USDA and BLEND interoperability proof](proof/milestone-9-interop.png)

This 768×512 SSAA 2 perspective ACES render shows a sphere imported from ASCII FBX, another from USDA, and a quad read from an uncompressed DNA `.blend` fixture. Two fresh native CLI workflows and a repeated render produced byte-identical scene JSON, PNG, FBX, and USDA files. PNG SHA-256: `de01aa50dd13f62c7feec3bed08255ca6e625f56ae5302adb1036b9bcdab5ad8`; scene SHA-256: `719e6d7ba5847aa2f21357ec04bad63a51a52ebb0f61f50695f8fe679b10a1c0`. The reproducible inputs are [proof/milestone-9-interop.scene.json](proof/milestone-9-interop.scene.json), [proof/milestone-9-cube.fbx](proof/milestone-9-cube.fbx), [proof/milestone-9-cube.usda](proof/milestone-9-cube.usda), and [proof/milestone-9-quad.blend](proof/milestone-9-quad.blend). FBX SHA-256 is `b190c5ae31054c44e4d24b0c00ca46db2986700436d549abcc2c6459513f2138`; USDA SHA-256 is `96c2c6fb1e51eb496f2cf0e8bec1daec2e5debfc130263ceb7b77cc736768dfb`; BLEND SHA-256 is `8bf8424597e92a2fe14c5af58d9e4fd86023f0c917fcb4c579722e719d488a61`. Blood checks pass with 424/424 tests; MCP unit tests pass 11/11, and the interoperability MCP integration verifies exact round trips and atomic errors.

Animation kernel (`animation.blood`): `sample_keyframes(keys, frame, easing)` samples a keyframe track deterministically — end keys hold outside the track, progress between keys passes through `linear`, `ease_in`, `ease_out`, `ease_in_out` or `smoothstep`, and unknown easings or empty tracks return `.None` instead of guessing. Playback loop modes (`once` clamp, `loop` wrap with period last-first, `pingpong` reflect) map any absolute frame into the track via `looped_frame` / `sample_keyframes_looped`; unknown modes are `.None` too. `sample_material_channels(keys, frame, easing, mode)` samples the optional `metallic`/`roughness`/`alpha` keyframe channels with the same easing and loop mapping, returning `.None` per channel that no key carries. Pure functions only: no clock or randomness, so any frame renders byte-identically on repeat. Group E persists tracks in scene.json and exposes CLI/RPC keyframe commands plus render-frame on top of this kernel.

## Animation and frame rendering

Animation tracks are optional per-node scene fields: `keyframes` contains `{frame, transform}` records, while `easing` and `loop_mode` configure the track. Missing fields default to `[]`, `linear`, and `once`, so legacy scene JSON loads unchanged and animation-free nodes keep their existing encoding. Scene schema remains backward compatible at version 10.

A keyframe may also carry optional `metallic`, `roughness` and `alpha` values (each 0..1) alongside `transform` and the `emission` multiplier. A channel a key does not carry leaves the material's authored value in force, so scenes without material keys render byte-identically to before. Sampling interpolates each channel across the keys that carry it, with the track easing and the same `once`/`loop`/`pingpong` frame mapping as transform sampling (`sample_material_channels`); a channel no key carries samples as absent. Posed overrides are per-node and never edit the shared material. Metallic and roughness feed the existing shading path; alpha is carried through to the resolved material and blends in the renderer, so a keyframed fade is visible in `render-frame` output.

Easing names are `linear`, `ease_in`, `ease_out`, `ease_in_out`, and `smoothstep`; inputs are clamped to `0..1` with pinned endpoints. Sampling holds the first/last key outside the track, and a later key wins when duplicate frames are supplied directly to the kernel. Loop modes are `once` (clamp), `loop` (wrap with period `last-first`), and `pingpong` (reflect at both ends); the keyframed emission multiplier follows the same loop mapping as the transform, so a looping pulse stays in step instead of holding its last key.

```powershell
.\blender.exe keyframe set box 0 --pos=0,0,0 --dir . --json
.\blender.exe keyframe set box 24 --pos=3,0,0 --rot=0,45,0 --easing smoothstep --loop pingpong --dir . --json
.\blender.exe keyframe set box 24 --metallic 0.9 --roughness 0.2 --alpha 0.5 --emission 2.5 --dir . --json
.\blender.exe keyframe list box --dir . --json
.\blender.exe keyframe delete box 24 --dir . --json
.\blender.exe render-frame 12 --view iso --out frame-12.png --ssaa 2 --dir . --json
```

`set` stores keys in frame order and replaces an existing key at the same frame. Unspecified transform channels come from that key, or from the node's stored transform for a new key. `--metallic`, `--roughness` and `--alpha` patch the key's material channels the same way: a passed value wins, an omitted flag keeps what the key already carried (or leaves the channel absent on a new key). `--emission` patches the key's emission multiplier (finite, 0..64; above 1.0 pulses brighter than the material) with the same keep-on-omit rule, so re-setting a frame never silently resets a pulse to 1.0. `easing`/`loop_mode` are track-level settings and are preserved when omitted. Every successful set/delete is one undoable mutation. Unknown nodes, easing or loop names, invalid frames, malformed transforms, out-of-range or non-finite material channels, and missing delete frames return clean JSON errors without changing scene or history.

RPC accepts `keyframe` with `action: set|list|delete`, or the explicit `keyframe_set`, `keyframe_list`, and `keyframe_delete` methods. Use `node` (or `target`) and `frame`; pass `pos`/`rot`/`scale` at the top level or inside `transform`, with vectors as arrays, objects, or `x,y,z` strings. `keyframe_set` also accepts `metallic`, `roughness` and `alpha` numbers (0..1) and an `emission` multiplier (0..64); absent or `null` keeps each value as carried. `render_frame` (also `render-frame`) accepts the same view/output/SSAA/shadow options as `render`.

A short agent workflow is one scene call, two keyframe calls, and one pose render:

```powershell
'{"jsonrpc":"2.0","id":1,"method":"create_scene","params":{"objects":[{"name":"box","kind":"cube","size":2}]}}',
'{"jsonrpc":"2.0","id":2,"method":"keyframe_set","params":{"node":"box","frame":0,"pos":[0,0,0]}}',
'{"jsonrpc":"2.0","id":3,"method":"keyframe_set","params":{"node":"box","frame":24,"pos":[3,0,0],"easing":"smoothstep","loop":"pingpong"}}',
'{"jsonrpc":"2.0","id":4,"method":"render_frame","params":{"frame":12,"out":"frame-12.png"}}' | .\blender.exe serve --dir builds/motion
```

`render-frame` samples every track into a temporary posed copy and renders it without saving that pose or adding history. The stored scene and `.history.json` remain byte-identical, and repeating the same frame produces byte-identical responses and PNG files.

## Deterministic particle systems (schema v5+)

Particle emitters are stored in the optional top-level `particles` array. Legacy scenes without that array load with no emitters. `create_scene` accepts `particles`, `scene_patch` upserts them and accepts `remove_particles`, and `scene_diff` reports emitter additions, removals and changes.

```powershell
.\blender.exe particle set sparks --kind surface --target cube1 --count 64 --lifetime 48 --velocity 0,1.2,0 --gravity on --size_min 0.04 --size_max 0.12 --materials hot,cool --seed 42 --dir . --json
.\blender.exe particle list --dir . --json
.\blender.exe particle delete sparks --dir . --json
.\blender.exe render-frame 12 --out particles.png --ssaa 2 --dir . --json
```

RPC exposes `particle` with `action: set|list|delete`, plus explicit `particle_set`, `particle_list` and `particle_delete` methods. The MCP app exposes the same operations as `scene_particle`; `scene_create` and `scene_patch` also accept particle records. Invalid kinds, counts, lifetimes, sizes, vectors, targets and material references return clean JSON errors without changing scene or history.

| Emitter `kind` | Deterministic emission domain |
|---|---|
| `point` | Every particle starts at `origin` (or `pos`). |
| `sphere` | Seeded uniform directions on a sphere surface; `extent.x` or `radius` is the radius. |
| `box` | Seeded positions inside the `extent` half-extents around `origin`. |
| `surface` | Seeded triangle and barycentric samples on the named `target` object's posed, world-transformed mesh. |

`count` accepts 1..4096 and `lifetime` accepts 1..1,000,000 frames. All particles are born at frame 0 and are absent at and after `lifetime`. Velocity is in world units per second at a fixed 24 fps; optional gravity applies `-9.81` world units/s² on Y. `size_min`/`size_max` and the optional `materials` list are sampled per particle. A local fixed-seed xorshift64* generator determines every sample; no clock, host RNG or hash iteration participates.

Rendering expands live particles into temporary 8-segment, 4-ring sphere instances (48 triangles each), with per-instance scale and named material. Still `render` evaluates frame 0; `render-frame` evaluates the requested pose and particle age. Expansion never saves instance nodes, changes scene JSON or adds history. Instance triangles count against `max_tris`, and over-budget renders fail with a JSON error.

### Milestone 1 proof

![Deterministic surface particle emitter rendering glowing instanced spheres](proof/milestone-1-particles.png)

This 512×512 SSAA 2 frame uses a 64-particle surface emitter with two materials, seed 42, velocity and gravity at frame 12. Two fresh native workflows produced byte-identical scene JSON and PNG. PNG SHA-256: `23dcff05dc2d634249699dce7a988659524ac72e739d7b673d09a439a2c2ff1b`; scene SHA-256: `2a8d6d23dbfbe3cf882355f2fa488f7ea172ab5b3311219b21c3cde21853daf5`. The reproducible input is [proof/milestone-1-particles.scene.json](proof/milestone-1-particles.scene.json). Blood checks pass with 424/424 tests.

## Deterministic bloom and glare (schema v6)

Bloom is a post-compositing pass applied after surface tone mapping and after SSAA resolves to the final RGB image. It runs identically for orthographic and perspective renders. The default `bloom_intensity: 0` bypasses the pass completely, preserving earlier render bytes; legacy scene settings default to the same disabled state.

```powershell
.\blender.exe render --out bloom.png --bloom_threshold 0.55 --bloom_radius 8 --bloom_intensity 2 --ssaa 2 --dir . --json
```

| Setting | Range | Behavior |
|---|---|---|
| `bloom_threshold` | 0..1 | Luma above this value contributes to the bright pass; higher values restrict glare to brighter pixels. |
| `bloom_radius` | 0..32 pixels | Radius of the deterministic separable blur; larger values spread glare farther. |
| `bloom_intensity` | 0..4 | Additive glare strength; 0 is an exact bypass. |

The bright pass uses fixed integer luma and channel arithmetic. Horizontal and vertical prefix-sum blurs walk pixels in a fixed order, and the final additive combine clamps to RGB8 without changing alpha. There is no host RNG, clock, GPU or map iteration. The settings persist in `scene.json` through `create_scene` and `scene_patch`; CLI and RPC render calls accept matching overrides, and MCP exposes them on `scene_render` and `scene_render_frame`. Render responses report the three values actually used. Invalid values return clean JSON errors.

### Milestone 2 proof

![Deterministic post-tone-mapping bloom around an emissive sphere](proof/milestone-2-bloom.png)

This 512×512 SSAA 2 ACES render uses threshold 0.55, radius 8 and intensity 2. Two fresh native workflows produced byte-identical scene JSON and PNG. PNG SHA-256: `5933582976a297716ecf41de1396ed68d2c497a3f5daa2856c3ecd83d7024ce8`; scene SHA-256: `8de999ba46571e624b82ca3626865d82f1af94c71cd3d513b07bcd581cbb819f`. The reproducible input is [proof/milestone-2-bloom.scene.json](proof/milestone-2-bloom.scene.json). Blood checks pass with 424/424 tests.

## PNG textures and generated UVs (schema v7)

Every primitive already carries deterministic UVs, and OBJ import/export preserves them. Schema v7 adds named-material image mappings for albedo, tangent-space normal maps, and height/bump maps. Image paths are resolved relative to the scene directory; absolute paths are also accepted. PNGs are decoded once per render into runtime RGBA buffers, capped at 16,000,000 pixels. Runtime pixels are never written to `scene.json`, so moving a scene requires moving its referenced images with it.

```powershell
.\blender.exe add cube --name textured --size 2 --color '#ffffff' --texture albedo.png --normal_texture normal.png --bump_texture bump.png --texture_repeat 2,2,1 --texture_offset 0,0,0 --normal_strength 0.8 --bump_strength 0.6 --dir . --json
.\blender.exe op textured material --texture_offset 0.25,0.125,0 --dir . --json
.\blender.exe render --projection perspective --camera_pos 4,3,4 --look_at 0,0,0 --out textured.png --dir . --json
```

RPC `add`/`op` accepts the same flat fields. `create_scene` and `scene_patch` accept a nested material mapping:

```json
{
  "name": "textured",
  "base_color": "#ffffff",
  "texture": {
    "image": "albedo.png",
    "normal_image": "normal.png",
    "bump_image": "bump.png",
    "repeat": [2, 2, 1],
    "offset": [0, 0, 0],
    "normal_strength": 0.8,
    "bump_strength": 0.6
  }
}
```

MCP exposes the flat controls on `scene_add` and `scene_op`, and nested mappings through `scene_create` and `scene_patch`. `texture`, `normal_texture`, and `bump_texture` accept `null` to clear an individual path; nested `texture: null` clears the whole mapping. Repeat X/Y must be non-zero, offsets must be finite, and normal/bump strengths are in `0..4`. Sampling is deterministic nearest-neighbor with wrapped repeat/offset. Albedo multiplies the material base color. Normal maps use a UV-derived tangent basis; bump maps use fixed adjacent-texel height derivatives. Both projections interpolate UVs, including perspective-correct interpolation and UV-aware near-plane clipping. Missing files, non-PNG input, malformed PNGs, and invalid mapping values return actionable JSON errors without crashing.

### Milestone 3 proof

![Deterministic PNG albedo normal and bump mapping on a cube](proof/milestone-3-textures.png)

This 512×512 SSAA 2 perspective ACES render uses an 8×8 albedo, normal, and bump PNG set with repeat 2×2, normal strength 0.8, and bump strength 0.6. Two fresh native CLI workflows produced byte-identical scene JSON and PNG. PNG SHA-256: `9d03a4f0c01c3e0f6a40430923698073e732fe91126f7af38c708f6ece2546c1`; scene SHA-256: `c99e7cceaa1b63d918312224938c997280521a04d0b3c94c2f859125c25e72df`. The reproducible input is [proof/milestone-3-textures.scene.json](proof/milestone-3-textures.scene.json), with its three referenced images beside it in `proof/`. Blood checks pass with 424/424 tests; MCP unit tests pass 11/11, and the texture, particle, and bloom MCP integrations pass.

## Deterministic screen-space refraction (schema v8)

Named materials accept `transmission` (`0..1`, default `0`), `ior` (`1..3`, default `1.5`), and `thickness` (`0..16`, default `0.35`). Legacy materials omit these fields and remain exactly opaque. The controls are available through CLI `add`/`op material`, RPC `add`/`op`, nested material records in `create_scene`/`scene_patch`, and MCP `scene_add`/`scene_op`.

```powershell
.\blender.exe add sphere --name glass --radius 1.2 --color '#ffffff' --roughness 0.05 --transmission 0.92 --ior 1.45 --thickness 0.9 --dir . --json
.\blender.exe op glass material --ior 1.33 --thickness 1.2 --dir . --json
.\blender.exe render --projection perspective --camera_pos 3,2,6 --look_at 0,0,0 --out glass.png --dir . --json
```

For each glass fragment, the renderer evaluates Snell's law with the shaded normal and active camera ray, then projects the refracted direction into a screen-pixel offset scaled by thickness. Orthographic and perspective paths both participate, including textured normal/bump normals. Opaque nodes render first into a fixed source color buffer; transmissive nodes render afterward, so the result does not depend on whether glass appears before or after the backdrop in scene order. The post-pass samples that source with deterministic nearest-pixel clamping and adds the material-tinted background before SSAA resolution and bloom. Diffuse contribution scales with `1 - transmission`, while specular and emission remain visible. Transmission `0` bypasses the extra traversal and post-pass exactly.

This is a single-layer screen-space approximation, not recursive ray-traced glass: off-screen samples clamp to the frame, and the saved source contains opaque surfaces rather than repeated refractive bounces. Invalid ranges return clean JSON errors without changing scene or history.

### Milestone 4 proof

![Deterministic screen-space glass refraction over a textured backdrop](proof/milestone-4-refraction.png)

This 512×512 SSAA 2 perspective ACES render places a transmission 0.92, IOR 1.45, thickness 0.9 glass sphere before a PNG-textured backdrop in node order. Two fresh native CLI workflows produced byte-identical scene JSON and PNG. PNG SHA-256: `fe2b2c0a4cda8668c16af0b6fed2e8e66a44fa7ad59694d35f41d91118717e65`; scene SHA-256: `4fa0211b236148b5343db83fe3c44dbf4e0957570bcca3731f9efcc934ade087`. The reproducible input is [proof/milestone-4-refraction.scene.json](proof/milestone-4-refraction.scene.json), with its referenced texture images beside it in `proof/`. Blood checks pass with 424/424 tests; MCP unit tests pass 11/11, and the refraction, texture, particle, and bloom MCP integrations pass.

## Advanced modelling, curves, text and metaballs

The new operations are available through CLI/RPC `op` and MCP `scene_op`; the new primitive kinds are available through `add`, batch object records, and MCP `scene_add`. They bake ordinary indexed meshes into the existing versioned scene format, so those modelling features required no new scene fields.

```powershell
.\blender.exe op smooth subsurface levels=2 --dir . --json
.\blender.exe op shell solidify thickness=0.12 --dir . --json
.\blender.exe op reduced decimate ratio=0.45 --dir . --json
.\blender.exe op cut knife pos=0,0,0 normal=0,1,0 --dir . --json
.\blender.exe op loop loopcut axis=x offset=0.5 --dir . --json
.\blender.exe op mesh weld epsilon=0.000001 --dir . --json
.\blender.exe op mesh fill_holes --dir . --json
.\blender.exe op mesh uv mode=planar axis=z --dir . --json
.\blender.exe add curve --name ribbon --points='0,0,0;1,0,0;1,1,0' --radius 0.1 --segments 12 --dir . --json
.\blender.exe add text --name title --text 'BLOOD 42' --size 1 --depth 0.15 --dir . --json
.\blender.exe add metaball --name blend --balls='0,0,0,0.8;0.8,0,0,0.8' --segments 24 --rings 12 --resolution 24 --dir . --json
```

| Feature | Deterministic behavior and limit |
|---|---|
| `subsurface` | Splits shared triangle edges and applies fixed-order neighbor smoothing. This is a smoothing subdivision surface, not a Catmull-Clark quad implementation; existing linear `subdivide` is unchanged. |
| `solidify` | Uses the existing normal-offset shell builder, reversing the second shell and bridging boundary edges with rim quads. |
| `decimate` | Collapses the shortest edge with index-order tie breaking, removes degenerate faces, and compacts unused vertices. `ratio` is in `0..1`; input is capped at 4,096 triangles to bound the deterministic quadratic search. |
| `knife` | Bisects every triangle against a finite point/normal plane and emits both sides with interpolated UVs. It does not cap the cut. |
| `loopcut` | Applies the same plane cut through the mesh AABB on `x`, `y`, or `z`, with `offset` strictly between 0 and 1. |
| `weld` | Merges positions within finite `epsilon` (default `0.000001`, maximum `1000000`) in first-representative order, preserves the first UV, removes degenerate and same-orientation cyclic duplicate triangles, and recomputes normals. Input is capped at 4,096 vertices and 4,096 triangles. |
| `fill_holes` | Finds directed boundary edges and fan-fills each unambiguous loop with reversed winding. Closed meshes are unchanged; non-manifold edges, ambiguous boundary vertices, repeated loops, and degenerate fans return clean errors. This is deterministic fan filling, not general concave-polygon triangulation. |
| `uv` | Replaces UVs using `planar`, `box`, `cylindrical`, or `spherical` projection. `axis` accepts `x`, `y`, or `z`; planar and radial projections normalize against the mesh AABB, while box projection chooses the dominant vertex-normal axis. |
| `curve` | Builds a capped circular tube along a polyline; `radius` is the bevel radius and `segments` controls the cross-section. Points use `x,y,z;x,y,z;...`. |
| `text` | Builds extruded geometry from a built-in 5×7 font. Supports A-Z, a-z, 0-9, space, dash, dot, and underscore, up to 64 bytes; unsupported glyphs return `invalid_params`. |
| `metaball` | Samples a summed inverse-square field from the first ball center with fixed-iteration binary search. `balls` uses `x,y,z,radius;...`, with 1..64 balls and `resolution` 4..64. The radial mesh is intended for star-shaped blended forms, not arbitrary non-star-shaped fields. |

Every generator validates its output and preserves deterministic position, UV, and triangle order. Missing UV arrays are filled deterministically where an operation needs them. Invalid parameters return clean JSON errors without changing scene or history.

### Milestone 5 proof

![Advanced modelling primitives and operations](proof/milestone-5-modelling.png)

This 768×512 SSAA 2 perspective ACES scene contains text, a beveled curve, blended metaballs, a solidified shell, smoothing subdivision, decimation, knife, and loop cut geometry. Two fresh native CLI workflows produced byte-identical scene JSON and PNG. PNG SHA-256: `250568e0847d31d9fbfb991b2c73faf7d64d6ab6edd97d2add9bc0de022a5cd3`; scene SHA-256: `4542b8a983e6dd8936f268a85318772e50505f69d2451a9a8c94e3e5c7ecd3c4`. The reproducible input is [proof/milestone-5-modelling.scene.json](proof/milestone-5-modelling.scene.json). Blood checks pass with 424/424 tests; MCP unit tests pass 11/11, and the modelling, refraction, texture, particle, and bloom MCP integrations pass.

## Proportional editing and snapping

`op <target> proportional` applies a mesh-local TRS delta with deterministic radial weights. `pos` is a translation delta, `rot` is an Euler delta in degrees, and `scale` is a multiplier. `center` defaults to the mesh AABB center, `radius` defaults to `1`, and `falloff` accepts `smoothstep` (default), `linear`, or `constant`. Vertices outside the radius are unchanged; output positions, normals, UVs, and triangle order are validated deterministically. Setting `proportional=true` on an existing mesh operation applies the same weighted delta after that operation, so modelling and proportional editing can be combined in one atomic call.

```powershell
.\blender.exe op mesh proportional pos=1,0,0 center=0,0,0 radius=2 falloff=linear --dir . --json
.\blender.exe op mesh subdivide levels=1 proportional=true pos=0.1,0,0 radius=10 falloff=constant --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"op","params":{"target":"mesh","op":"proportional","pos":[1,0,0],"center":[0,0,0],"radius":2,"falloff":"linear"}}' | .\blender.exe serve --dir .
```

Ordinary `op transform` keeps its original absolute-TRS behavior when the new options are absent. Add `snap=grid` with `grid=N` to round the requested anchor to a grid, or `snap=vertex|edge|face` with `snap_target=object` to adjust the requested translation to the nearest deterministic target point. Vertex ties use the first position, edge ties use triangle/edge order, and face snapping uses projection inside a triangle with closest-edge fallback. Snapping is evaluated in the edited node's local mesh space; target object transforms are not baked into the target mesh. Grid snapping needs no target, while vertex/edge/face snapping requires an existing `snap_target`.

```powershell
.\blender.exe op mesh transform pos=0.6,-0.6,1.4 snap=grid grid=1 --dir . --json
.\blender.exe op mesh transform pos=0.2,0.2,0.2 snap=vertex snap_target=target --dir . --json
```

MCP exposes the same controls on `scene_op`, including `proportional`, `center`, `radius`, `falloff`, `snap`, `snap_target`, and `grid`. Invalid modes, non-finite values, empty radii, missing targets, and invalid output meshes return stable JSON errors without changing scene or history. Current limits are local-space target geometry and no vertex-group selection mask; these remain explicit parity gaps rather than silent world-space behavior.

## Skeletal rigging, pose tracks and two-bone IK (schema v9)

Nodes may carry `bones`, long-form `skin` weights, and `pose_keyframes`. Bone records contain `name`, optional `parent`, `head`, and `tail`; skin records contain `vertex`, `bone`, and `weight`; pose keys contain `frame` and bone `rot_deg`/`pos` transforms. Legacy nodes default all three collections to empty. A node can have at most 64 bones and four influences per vertex. Weights are in `0..1`, references are validated, and each influenced vertex's weights are normalized by their fixed-order sum.

```powershell
.\blender.exe rig set arm --bone root --head 0,-1,0 --tail 0,0,0 --dir . --json
.\blender.exe rig set arm --bone child --parent root --head 0,0,0 --tail 0,1,0 --dir . --json
.\blender.exe rig skin arm --vertex 2 --bone child --weight 1 --dir . --json
.\blender.exe rig pose arm 0 --bone child --rot 0,0,0 --dir . --json
.\blender.exe rig pose arm 24 --bone child --rot 0,0,45 --dir . --json
.\blender.exe render-frame 12 --out posed.png --dir . --json
.\blender.exe rig ik --root 0,0,0 --joint 1,0,0 --end 2,0,0 --target 2,1,0 --bend 0,1,0 --dir . --json
```

RPC exposes the same operations as `rig` with `action: set|skin|pose|ik`; MCP exposes `scene_rig`. Mutations are atomic and undoable. Pose tracks use the node's existing easing and loop mode. `render-frame` samples forward kinematics and skins a temporary posed copy, then recomputes normals; the stored rest mesh and history remain unchanged. Nodes without pose tracks bypass rig evaluation exactly. Still `render` continues to show the stored rest mesh.

The IK action is a deterministic analytic two-bone solver, not a general iterative constraint system. It preserves both bone lengths, clamps unreachable targets to the reachable span, and uses the supplied bend hint with a fixed fallback axis. FK uses Euler rotations around bone heads with recursive parent composition and a 64-level depth cap. Invalid references, cycles, weights, transforms, and track settings return clean JSON errors without saving partial changes.

### Milestone 6 proof

![Rest and posed skeletal meshes](proof/milestone-6-rig.png)

This 768×512 SSAA 2 frame 12 render compares an upright REST mesh with a POSE mesh whose upper vertices are weighted to a parented child bone. Two fresh native CLI workflows produced byte-identical scene JSON and PNG. PNG SHA-256: `8ca4ea3c00b51e72ca3378e05e0b9ae587819fea5e00a28d96c1bfbbb5df05b2`; scene SHA-256: `4e179e0be5d2eb94b233c84a592e2e4bb2d3a2cf18c9adf52100c32cb44ba7e3`. The reproducible input is [proof/milestone-6-rig.scene.json](proof/milestone-6-rig.scene.json). Blood checks pass with 424/424 tests; MCP unit tests pass 11/11, and the rig, modelling, refraction, texture, particle, and bloom MCP integrations pass.

## Deterministic rigid bodies, cloth and bake (schema v10)

The optional top-level `bodies` and `cloth` arrays store physics settings. Legacy scenes default both to empty and bypass physics exactly. CLI and JSON-RPC expose `physics` with `action: body|cloth|bake`; MCP exposes the same operations as `scene_physics`. Every mutation is validated, atomic, and undoable.

```powershell
.\blender.exe physics body ball --mass 2 --velocity 0.8,-1.5,0 --angular_velocity 0,0,35 --gravity on --restitution 0.55 --dir . --json
.\blender.exe physics cloth cloth --pinned 0,1,2,3,4,5,6,7,8 --gravity on --damping 0.96 --stiffness 0.65 --dir . --json
.\blender.exe physics bake ball --start 0 --end 48 --dir . --json
.\blender.exe render-frame 12 --out physics.png --dir . --json
```

Rigid bodies use fixed 24 fps semi-implicit Euler integration with gravity `-9.81` on Y, linear and angular velocity, optional gravity, `0..1` restitution, and a `fixed` flag. Ground contact clamps the node origin to world Y=0 and reflects downward velocity by restitution. This is a deterministic point-body ground simulation, not object-object collision or a general constraint solver. Mass must be positive and finite; velocities must be finite.

Cloth uses fixed-step Verlet integration, four deterministic edge-constraint iterations per step, pinned vertex indices, `0..1` damping and stiffness, optional gravity, and a world-Y=0 ground clamp. Pins remain at their rest positions and normals are recomputed after deformation. Cloth does not self-collide. Simulated frames are capped at 100,000; scenes without physics retain the existing uncapped frame behavior.

Still `render` shows the stored initial state. `render-frame` evaluates transform tracks, rig poses, and physics on a temporary copy without saving the pose or adding history; repeating the same frame starts again from the stored scene and produces identical bytes. `physics bake` writes inclusive `start..end` rigid-body transforms as linear `once` keyframes, with at most 10,000 keys, then removes that live body so playback is not simulated twice. Existing keys inside the range are replaced; cloth remains live. Baked playback and direct simulation produce identical transforms and render bytes.

### Milestone 7 proof

![Deterministic rigid-body and pinned cloth simulation](proof/milestone-7-physics.png)

This 768×512 SSAA 2 perspective ACES frame 12 render contains a falling, rotating rigid ball and an eight-division cloth sheet pinned along one edge. Two fresh native CLI workflows and a repeated render produced byte-identical scene JSON and PNG. PNG SHA-256: `f4720bf7ff88630244a3ed167d8b18a7c38db374061ce9084d7b03e5603c0599`; scene SHA-256: `e67ac273d680f13009dad1a640a7ed85c0811ffdfc70f39320863a12ee29444d`. The reproducible input is [proof/milestone-7-physics.scene.json](proof/milestone-7-physics.scene.json). Blood checks pass with 424/424 tests; MCP unit tests pass 11/11, and physics plus all six earlier MCP integrations pass. The schema-v9 rig proof also rendered byte-identically under separately built v9 and v10 binaries.

## Fixed-seed path tracing, denoising, motion blur and depth of field

Path tracing is an opt-in render-local mode; scene JSON remains schema v10 and existing raster renders keep their exact defaults. It works with orthographic and perspective cameras, generated UVs, PNG albedo/normal/bump maps, emission, metallic/roughness materials, and transmission/IOR. CLI and JSON-RPC accept the controls on `render` and `render_frame`; MCP exposes them on `scene_render` and `scene_render_frame`.

| Option | Default | Range and behavior |
|---|---:|---|
| `path_tracing` | `false` | Enables the CPU path tracer instead of the rasterizer. |
| `path_samples` | `16` | 1..32 primary samples per pixel per temporal tap; replaces SSAA for path-traced renders. |
| `path_seed` | `1` | Unsigned 64-bit seed for the local xorshift64* generator. |
| `path_bounces` | `3` | 1..6 nearest-hit bounces per primary ray. |
| `denoise` | `false` | Deterministic 3×3 per-channel median filtering in linear HDR before tone mapping. |
| `motion_blur` | `false` | Enables five temporal taps with weights 1:2:3:2:1. |
| `motion_shutter` | `0.5` | 0..1 frame offset; 0 is an exact single-frame bypass. |
| `dof_aperture` | `0` | 0..1 world-unit lens radius; 0 disables depth of field. |
| `dof_focus_distance` | `5` | Positive focus distance along the camera forward axis. |

`denoise`, `motion_blur`, and a non-zero `dof_aperture` require `path_tracing`; requesting them without it returns `invalid_params`. Path responses report every effective value under `quality`.

```powershell
.\blender.exe render-frame 12 --out path.png --projection perspective --camera_pos 4,3,6 --look_at 0,0,0 --path_tracing on --path_samples 16 --path_seed 42 --path_bounces 3 --denoise on --motion_blur on --motion_shutter 0.5 --dof_aperture 0.08 --dof_focus_distance 5 --tone_map aces --dir . --json
```

Every triangle, pixel, sample, bounce, and temporal tap runs in a fixed order. There is no host RNG, clock, GPU, or hash iteration. Direct lighting uses deterministic shadow rays; diffuse and metallic lobes use fixed material selection with analytic dielectric highlights, avoiding unbounded stochastic firefly weights. Transmission follows Snell's law, including total internal reflection. Per-sample radiance is clamped to 8 before accumulation. The median denoiser blends 35% center with 65% local median, then exposure/tone mapping and the existing bloom pass run in that order.

Motion blur evaluates adjacent integer frames and linearly blends transforms and mesh vertices at fractional tap times. It clamps negative time to frame zero and expands particles at each tap's ceiling frame, so deforming-particle motion is an approximation rather than motion-vector blur. Depth of field samples a deterministic disk lens and aims each ray at the focus plane. Legacy `render`/`render-frame` tracing keeps its original sequential sample order and brute-force triangle intersection for byte compatibility; `perf-render` adds the deterministic BVH and independent-pixel tiling described below. Total work is capped at 4,000,000 primary samples including temporal taps, with a clean JSON error above the cap.

### Milestone 8 proof

![Fixed-seed path tracing with glass motion blur and depth of field](proof/milestone-8-pathtrace.png)

This 256×192 perspective ACES frame 6 render uses six samples, seed 42, three bounces, five temporal taps, shutter 1, aperture 0.16, focus distance 7.2, linear-HDR median denoising, and a checker target behind the glass. Two fresh native CLI workflows and a repeated render produced byte-identical scene JSON and PNG. PNG SHA-256: `a9d871bb314bf103718b48f2b1f828744a7ce0ab7428b1115815a892c1cf6a31`; scene SHA-256: `c9d1afb573349d30e3cbf86575d45fe12987db33e19bc5af37f2d4957585b54e`. The reproducible input is [proof/milestone-8-pathtrace.scene.json](proof/milestone-8-pathtrace.scene.json). Blood checks pass with 424/424 tests; MCP unit tests pass 11/11, and the path-tracing MCP integration passes. A schema-v10 raster proof also rendered byte-identically under separately built pre-path-tracing and path-tracing binaries.

Reproduce the proof render from the checked-in scene:

```powershell
.\blender.exe render-frame 6 --out proof.png --width 256 --height 192 --ssaa 1 --shadows on --projection perspective --camera_pos 4,3,6 --look_at 0,0,0 --tone_map aces --exposure 1.2 --ambient_intensity 0.35 --sky_color '#bfd8ff' --ground_color '#253040' --path_tracing on --path_samples 6 --path_seed 42 --path_bounces 3 --denoise on --motion_blur on --motion_shutter 1 --dof_aperture 0.16 --dof_focus_distance 7.2 --bloom_threshold 0.8 --bloom_radius 4 --bloom_intensity 0.15 --dir . --json
```

## Deterministic fog and versioned feature extensions

The `wave` route exposes feature-wave capabilities through CLI, JSON-RPC and MCP with the same atomic set/list/delete semantics. Structured records live in the optional scene.json `extensions` array; older scenes have no array and retain their exact render bytes. Each record contains `feature`, `name`, and structured `data`, encoded in insertion order with canonical feature fields.

```powershell
.\blender.exe wave fog set --name main --density 1.1 --start 0 --end 1.2 --anisotropy 0.35 --color '#8ea9c2' --dir . --json
.\blender.exe wave fog list --dir . --json
.\blender.exe wave fog delete --name main --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"wave","params":{"feature":"fog","action":"set","name":"main","data":{"density":1.1,"start":0,"end":1.2,"anisotropy":0.35,"color":"#8ea9c2"}}}' | .\blender.exe serve --dir .
```

MCP exposes the same operation as `scene_wave` with `{ feature: "fog", action: "set|list|delete", name?, data?, dir? }`. Fog `density` accepts 0..4, `start`/`end` satisfy `0 <= start < end <= 2` in normalized screen radius, `anisotropy` accepts -1..1, and `color` accepts `#rrggbb`. Invalid requests return clean JSON errors without changing scene or history. Zero density is an exact bypass.

**Limit:** this milestone is a deterministic screen-space fog/volumetric approximation applied to RGBA pixels after bloom and before PNG encoding in orthographic, perspective and path-traced renders. It uses normalized radial distance and direction, not a depth-buffered participating-media integrator; it does not claim true light scattering or object-depth occlusion.

### Milestone 10 proof

![Deterministic screen-space fog proof](proof/milestone-10-fog.png)

This 640×420 SSAA 2 perspective ACES render uses one CLI `wave fog set` call. Two fresh CLI/RPC workflows and a same-directory repeat produced byte-identical scene JSON and PNG. PNG SHA-256: `40e754a84425051967e0b802f1944f31d8c1d9f662917a8bacb77658cb0c99d8`; scene SHA-256: `2846938b7a9f1bb46db574315a732db0a3a64af90eb4b4847edb5005096d9166`. The reproducible input is [proof/milestone-10-fog.scene.json](proof/milestone-10-fog.scene.json). Blood checks pass with 432/432 tests; MCP unit tests pass 11/11, and the fog MCP integration verifies extension round trips, deterministic renders and atomic errors.

## Deterministic hair and fur

`wave hair set` roots a fixed-seed set of solid tube strands on triangles of a target mesh. One call accepts `target`, `count` (1..256), `length` (0..20), `radius` (0..0.5), `bend` (-4..4), `segments` (1..16), `sides` (3..8), `seed`, and an optional named `material`; an empty material inherits the target's material. Roots use deterministic triangle/barycentric sampling, and strand frames, taper, bend, caps, normals, and UVs are generated in fixed index order.

```powershell
.\blender.exe wave hair set --name fur --target skin --count 96 --length 0.75 --radius 0.018 --bend 0.45 --segments 5 --sides 4 --seed 42 --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"wave","params":{"feature":"hair","action":"set","name":"fur","data":{"target":"skin","count":96,"length":0.75,"radius":0.018,"bend":0.45,"segments":5,"sides":4,"seed":42}}}' | .\blender.exe serve --dir .
```

MCP uses `scene_wave` with `feature: "hair"` and the same `data`. Generated nodes are runtime-only: scene.json stores the compact extension, not duplicate strand meshes. Scene loading regenerates current strands for inspect, editing and rendering, so target transform/pose edits cannot leave stale saved hair. Delete removes both the extension and its runtime node. Missing targets/materials, name conflicts, invalid ranges and budget overflows are atomic JSON errors.

**Limit:** strands are capped solid tubes with deterministic bend, not artist-groomed curves, hair dynamics, or per-strand physical simulation.

### Milestone 11 proof

![Deterministic hair and fur proof](proof/milestone-11-hair.png)

This 640×420 SSAA 2 perspective ACES render compares 96 seeded strands on the left sphere with an ungaired sphere on the right. Two fresh CLI/RPC workflows and a repeat render produced byte-identical compact scene JSON and PNG. PNG SHA-256: `4486b93d300821672f245c3f7bcc191a32f205be32f31f23b0dbc1d9aaf91eaf`; scene SHA-256: `9c11e37f5ae5b2a8197dd1223f523d04fdec54e3926312d3e0d7f295a4a46b30`. The reproducible input is [proof/milestone-11-hair.scene.json](proof/milestone-11-hair.scene.json). Blood checks pass with 439/439 tests; MCP unit tests pass 11/11, and the hair MCP integration verifies 512 triangles in its smaller fixture, compact persistence, deterministic renders and atomic errors.

## Deterministic ocean and water surfaces

`wave ocean set` creates a frame-evaluated water grid and its reusable `<name>__material`. Controls are `size` (0..100), `resolution` (1..64), `amplitude` (0..5), `choppiness` (0..2), `wind_speed` (0..20), `wind_direction` (0..360 degrees), `level` (-10..10), `seed`, `color`, `metallic`, `roughness`, `emission`, and `transmission`. Four fixed-order directional sine components use seeded phase offsets and a fixed 24 fps time base; choppiness displaces grid X/Z as well as Y.

```powershell
.\blender.exe wave ocean set --name ocean --size 12 --resolution 32 --amplitude 0.35 --choppiness 0.8 --wind_speed 1.4 --wind_direction 45 --seed 42 --dir . --json
.\blender.exe render-frame 12 --out ocean.png --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"wave","params":{"feature":"ocean","action":"set","name":"ocean","data":{"size":12,"resolution":32,"amplitude":0.35,"choppiness":0.8,"wind_speed":1.4,"wind_direction":45,"seed":42}}}' | .\blender.exe serve --dir .
```

MCP uses `scene_wave` with `feature: "ocean"`; `scene_render_frame` evaluates the requested frame. The grid is runtime-only and regenerated on load/render, while scene.json keeps only the compact extension and water material. A resolution of N produces exactly `(N+1)^2` vertices and `2*N^2` triangles. Invalid ranges, material conflicts and budget overflows are atomic JSON errors. Delete removes the runtime node and extension; the named material remains reusable.

**Limit:** this is a deterministic directional-wave surface, not a computational-fluid-dynamics ocean, spray simulator, or conservative water-volume solver.

### Milestone 12 proof

![Deterministic ocean proof](proof/milestone-12-ocean.png)

This 640×420 SSAA 2 perspective ACES frame-12 render shows a 32-division wave grid around a buoy and marker. Two fresh CLI/RPC workflows and a repeat frame produced byte-identical compact scene JSON and PNG. PNG SHA-256: `890932f881c366d49d687ff7abd3f1576c8c05c5aa42f22de6b96c51705935d3`; scene SHA-256: `8c9450663c43f9f571884f83b1dc989ec660cefc7f8c7de38cbddd8756b50f93`. The reproducible input is [proof/milestone-12-ocean.scene.json](proof/milestone-12-ocean.scene.json). Blood checks pass with 446/446 tests; MCP unit tests pass 11/11, and the ocean MCP integration verifies compact persistence, 128 triangles in its fixture, animated frames, deterministic repeats and atomic errors.

## Geometry-nodes-style procedural graphs

`wave geometry set` evaluates a validated directed graph and stores it as a compact runtime extension. Node ids are unique, edge endpoints must exist, each `(to,input)` accepts only one edge, cycles are rejected, and Kahn topological evaluation uses stable node order. Join inputs are sorted by their explicit `input` index. Object keys and edge declarations are canonicalized, duplicate JSON keys are rejected, and numbers are normalized without losing integer precision.

Supported ops are source `cube`, `sphere`, `cylinder`, `plane`, `torus`, and `cone`; single-input `transform`, `array`, `subdivide`, `subsurface`, `solidify`, `bevel`, and `decimate`; and multi-input `join`. Sources take primitive dimensions/segments, transform takes `pos`/`rot`/`scale`, array takes `count` (1..64) and `offset`, and other operations use their existing modelling controls. A named top-level `material` is optional.

```json
{
  "nodes": [
    {"id":"source","op":"cube","inputs":{"size":1.2}},
    {"id":"array","op":"array","inputs":{"count":3,"offset":[1.8,0,0]}},
    {"id":"smooth","op":"subsurface","inputs":{"levels":1}}
  ],
  "edges": [
    {"from":"source","to":"array","input":0},
    {"from":"array","to":"smooth","input":0}
  ],
  "output":"smooth",
  "material":"graph-mat"
}
```

```powershell
.\blender.exe wave geometry set --name graph --data $graphJson --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"wave","params":{"feature":"geometry","action":"set","name":"graph","data":{"nodes":[{"id":"source","op":"cube","inputs":{"size":1}}],"edges":[],"output":"source"}}}' | .\blender.exe serve --dir .
```

MCP uses `scene_wave` with `feature: "geometry"` and the structured graph in `data`. Generated meshes are runtime-only and regenerated on load/render. Missing references, duplicate ids/inputs, cycles, unknown ops, invalid primitive values, missing materials and budget overflows return atomic JSON errors.

**Limit:** this is a deterministic mesh graph with a fixed op set, not Blender's complete field/instancing/node-group ecosystem.

### Milestone 13 proof

![Deterministic procedural geometry graph proof](proof/milestone-13-geometry.png)

This 640×420 SSAA 2 perspective ACES render uses one atomic scene call and one graph call to array three cubes, translate them, and apply smoothing subdivision. Two fresh CLI/RPC workflows and a repeat render produced byte-identical compact scene JSON and PNG. PNG SHA-256: `d450cf31146cceae0bedd44befaee1f10a21c66f49ffa6e14d2010c519374160`; scene SHA-256: `dd28cceba0d799710682ad077a08b9550fb83e3763334e6466e0ff26f0a6240e`. The reproducible input is [proof/milestone-13-geometry.scene.json](proof/milestone-13-geometry.scene.json). Blood checks pass with 453/453 tests; MCP unit tests pass 11/11, and the geometry MCP integration verifies 36 triangles in its fixture, canonical reordering, compact persistence, deterministic renders and cycle-error atomicity.

## Shader node graphs

`wave shader set` assigns a generated `<name>__material` to a target object and bakes a deterministic UV texture from a validated graph. Supported nodes are `rgb`, `value`, `texcoord`, seeded lattice `noise`, two-color `mix` with constant or linked `factor`, component-wise `math` (`add`, `subtract`, `multiply`, `divide`, `power`), and a required `principled` output. Color, factor, and math links are evaluated per texel in stable topological order. `metallic`, `roughness`, `emission`, `alpha`, and `transmission` are validated constants on the principled node; only `base_color` accepts a link.

```json
{
  "nodes": [
    {"id":"warm","op":"rgb","inputs":{"color":"#ff6038"}},
    {"id":"cool","op":"rgb","inputs":{"color":"#44aaff"}},
    {"id":"noise","op":"noise","inputs":{"scale":5,"seed":42}},
    {"id":"mix","op":"mix","inputs":{}},
    {"id":"out","op":"principled","inputs":{"metallic":0.35,"roughness":0.25,"emission":0.15}}
  ],
  "edges": [
    {"from":"warm","to":"mix","input":"a"},
    {"from":"cool","to":"mix","input":"b"},
    {"from":"noise","to":"mix","input":"factor"},
    {"from":"mix","to":"out","input":"base_color"}
  ],
  "output":"out",
  "target":"shader-sphere",
  "resolution":64
}
```

```powershell
.\blender.exe wave shader set --name shader --data $graphJson --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"wave","params":{"feature":"shader","action":"set","name":"shader","data":{"nodes":[{"id":"out","op":"principled","inputs":{"base_color":"#ff6038"}}],"edges":[],"output":"out","target":"cube","resolution":64}}}' | .\blender.exe serve --dir .
```

MCP uses `scene_wave` with `feature: "shader"`. Resolution accepts 1..256. The material stores a `shader://` texture reference while RGBA pixels remain runtime-only and regenerate on scene load; they are not duplicated into scene.json. Delete restores the target's previous material. Cycles, missing targets/references, duplicate inputs, linked PBR channels, divide by zero, non-finite output, and invalid ranges are atomic JSON errors. Ordinary PNG texture loading is unchanged.

**Limit:** graphs bake to a fixed UV texture with constant PBR channels; this is not a fully dynamic per-ray shader VM, OSL, or Blender's complete shader-node ecosystem.

### Milestone 14 proof

![Deterministic shader graph proof](proof/milestone-14-shader.png)

This 640×420 SSAA 2 perspective ACES render compares a 64×64 seeded two-color noise shader on the left sphere with the original smooth material on the right. Two fresh CLI/RPC workflows and a repeat render produced byte-identical compact scene JSON and PNG. PNG SHA-256: `e41f0627e26985ef11313012d4cdb5915ebcf2fde32034704c83b97885b02ad1`; scene SHA-256: `a999a8e9ca0a1a7692631fefd039d86c31b08e256fc97ac2655eac927c6447dd`. The reproducible input is [proof/milestone-14-shader.scene.json](proof/milestone-14-shader.scene.json). Blood checks pass with 460/460 tests; MCP unit tests pass 11/11, and the shader plus ordinary texture MCP integrations verify compact textures, deterministic renders, restore behavior and atomic errors.

## Deterministic sculpting brushes

`wave sculpt set` applies one named stroke immediately to a target mesh and stores its parameters plus affected-vertex count as a stroke record. Brushes are `draw` (along a supplied normal), `inflate` (along vertex normals), `smooth` (fixed-order Laplacian neighbors), `flatten` (onto a plane), `pinch` (toward the brush center), and `crease` (a signed radial ridge/valley profile along the supplied normal). Controls are `target`, `brush`, `center`, `radius` (0..100), `strength` (-2..2), `normal`, and `falloff` (`smoothstep`, `linear`, or `constant`; default `smoothstep`).

```powershell
.\blender.exe wave sculpt set --name inflate --target sphere --brush inflate --center 0,1,0 --radius 0.75 --strength 0.45 --dir . --json
.\blender.exe wave sculpt set --name smooth --target sphere --brush smooth --center 0,0.75,0.45 --radius 0.55 --strength 0.25 --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"wave","params":{"feature":"sculpt","action":"set","name":"stroke","data":{"target":"sphere","brush":"inflate","center":[0,1,0],"radius":0.75,"strength":0.35}}}' | .\blender.exe serve --dir .
```

MCP uses `scene_wave` with `feature: "sculpt"`. Strokes use the selected radial falloff and compute all output positions from the original mesh in fixed vertex order. Omitting `falloff` preserves the original smoothstep behavior and old stroke records remain valid. The edited mesh persists, but loading, inspecting, or rendering never reapplies the stroke. Duplicate stroke names, missing targets, empty radii, invalid normals/ranges/falloff, and invalid output meshes are atomic JSON errors. Delete removes only the stroke record; undo/redo remains the way to revert the mesh edit.

**Limit:** these are deterministic vertex brushes, not dynamic-topology sculpting, multiresolution displacement, or paint-based mask systems.

### Milestone 15 proof

![Deterministic sculpting proof](proof/milestone-15-sculpt.png)

This 640×420 SSAA 2 perspective ACES render compares an inflated and smoothed left sphere with an untouched right sphere. Two fresh CLI/RPC workflows and a repeat render produced byte-identical scene JSON and PNG, with no stroke accumulation. PNG SHA-256: `1cf9ce7afd25caac3ed97ecffe4fbaf053ad4c0c50f76f2a551ae4d672bd9c32`; scene SHA-256: `1dbc5207fa567a782521396bba5cc8d1e6f5678101ce2925fbd02650afd48c74`. The reproducible input is [proof/milestone-15-sculpt.scene.json](proof/milestone-15-sculpt.scene.json). Blood checks pass with 466/466 tests; MCP unit tests pass 11/11, and the sculpt MCP integration verifies affected counts, deterministic renders, unchanged scene bytes and atomic errors.

## Deterministic retopology

`wave retopo set` creates a new source-preserving mesh through the existing deterministic voxel surface remesher, reused as `union(mesh, mesh)`. Controls are `target`, `resolution` (4..64), `smooth` (0..1 Laplacian blend), `ratio` (0.05..1 decimation), optional named `material`, and persistent `offset` for side-by-side inspection. The generated node inherits the source parent, transform, and material unless overridden; source and output triangle counts are stored in the extension for agent inspection.

```powershell
.\blender.exe wave retopo set --name low --target source --resolution 5 --ratio 0.5 --smooth 0.1 --offset=-2.7,0,0 --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"wave","params":{"feature":"retopo","action":"set","name":"low","data":{"target":"source","resolution":5,"ratio":0.5,"smooth":0.1,"offset":[-2.7,0,0]}}}' | .\blender.exe serve --dir .
```

MCP uses `scene_wave` with `feature: "retopo"`. The source remains unchanged, while the generated mesh is runtime-only and regenerated on load/render so source edits and offsets cannot leave stale geometry. Name conflicts, missing targets/materials, invalid ranges, voxel budgets, and decimator limits are atomic JSON errors. Delete removes only the generated node and extension.

**Limit:** this is voxel surface extraction plus smoothing/decimation, not animation-friendly edge-flow quad retopology. The existing decimator rejects voxel outputs above its 4096-triangle cap with a clean error.

### Milestone 16 proof

![Deterministic retopology proof](proof/milestone-16-retopo.png)

This 640×420 SSAA 2 perspective ACES render places a decimated voxel sphere on the left beside its dense source on the right using persistent offset. Two fresh CLI/RPC workflows and a repeat render produced byte-identical compact scene JSON and PNG. PNG SHA-256: `b02fc68e3f439f4d117faead297b1ed344e032a10e96292cf4e1814fc6366924`; scene SHA-256: `aa67c239b492946e309e118e9f21729736cf7a0619020dc22b645720441246e5`. The reproducible input is [proof/milestone-16-retopo.scene.json](proof/milestone-16-retopo.scene.json). Blood checks pass with 472/472 tests; MCP unit tests pass 11/11, and the retopology MCP integration verifies a 224→72 triangle fixture, compact regeneration, deterministic renders and atomic errors.

## Deterministic UV texture painting

`wave paint set` applies one named stroke to the UV image on a target's named material. An explicit `material` can also assign a previously unassigned target. Controls are `target`, optional `material`, `uv` (`[u,v,0]`, with X/Y in 0..1), `radius` (greater than 0 and at most 2), `strength` (0..1), `color`, `brush` (`circle`, `box`, or `noise`), `seed`, relative PNG `image`, and `resolution` (4..256 when creating an image). Circle uses radial smooth falloff, box uses square falloff, and noise multiplies the same falloff by a fixed-seed per-texel hash. Every primitive's generated UVs can address the image.

```powershell
.\blender.exe wave paint set --name circle --target sphere --uv 0.5,0.55,0 --radius 0.38 --strength 0.9 --color '#ff6038' --brush circle --image sphere-paint.png --resolution 64 --dir . --json
.\blender.exe wave paint set --name grain --target sphere --uv 0.5,0.55,0 --radius 0.28 --strength 0.65 --color '#44aaff' --brush noise --seed 42 --image sphere-paint.png --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"wave","params":{"feature":"paint","action":"set","name":"detail","data":{"target":"sphere","uv":[0.25,0.75,0],"radius":0.12,"strength":1,"color":"#ffe66d","brush":"box","image":"sphere-paint.png"}}}' | .\blender.exe serve --dir .
```

MCP uses `scene_wave` with `feature: "paint"`. A new image starts from the material's base color; existing PNG pixels are loaded before each new stroke, so named strokes accumulate only when explicitly requested. RGBA pixels stay out of scene.json. Successful sets write the image through a temporary file and rename before committing the scene. Duplicate names, missing targets/materials, invalid UVs/ranges/colors/brushes, unsafe paths, empty brush footprints, and PNG I/O failures return clean JSON errors; validation failures leave scene, history, and image bytes unchanged. Loading and rendering never reapply stroke records. Delete removes only the record and preserves the painted material and PNG.

**Limit:** this is deterministic UV texel painting, not pressure/tilt input, projection painting, masks, or layer compositing. Deleting a record and scene undo/redo do not roll back already-written PNG pixels; use distinct image paths when earlier image bytes must be preserved.

### Milestone 17 proof

![Deterministic UV texture painting proof](proof/milestone-17-paint.png)

This 640×420 SSAA 2 perspective ACES render compares circle, seeded-noise, and box strokes on the left sphere with an untouched right sphere. Two fresh CLI/RPC workflows and a repeat render produced byte-identical scene JSON, painted PNG, and render PNG. Render SHA-256: `21773970fb7d6a02427ce34538ddea8b92fa00f0b1ac871fa701d77407103311`; scene SHA-256: `28494fe17d85630095f7c13bd086724789025888840de0d8643268236fb83e8a`; painted texture SHA-256: `753824b9d6fe01b9d3ca316690384a122c14a7ac285693db7bc032d23cad67a0`. The reproducible input is [proof/milestone-17-paint.scene.json](proof/milestone-17-paint.scene.json), with its relative [painted texture](proof/milestone-17-paint-texture.png). Blood checks pass with 479/479 tests; MCP unit tests pass 11/11, and the paint MCP integration verifies two independent workflows, exact repeat bytes, reloadable pixels, atomic errors, and delete behavior.

## HDRI environment lighting

`wave hdri set` activates one image-based environment for diffuse ambient lighting, metallic/environment reflection, and path-traced miss rays. Controls are a relative `image` (`.hdr` or `.png`), `intensity` (0..16), and Y `rotation` (-360..360 degrees). The set operation loads and projects the actual image before committing scene.json, forces the non-legacy shading path, and records the previous setting; delete removes the extension and restores that setting. Only one HDRI extension can be active at a time.

```powershell
.\blender.exe wave hdri set --name studio --image studio.hdr --intensity 1.2 --rotation 25 --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"wave","params":{"feature":"hdri","action":"set","name":"studio","data":{"image":"studio.hdr","intensity":1.2,"rotation":25}}}' | .\blender.exe serve --dir .
```

MCP uses `scene_wave` with `feature: "hdri"`. Radiance input supports flat RGBE, old-style repeat runs, and new scanline RLE with `-Y height +X width` orientation and `FORMAT=32-bit_rle_rgbe`. PNG input is accepted as linear low-dynamic-range radiance (`channel / 255`). Files are capped at 64 MiB and 1,000,000 pixels; unsafe paths, unsupported orientations/formats, truncated RLE, missing files, and invalid controls return clean JSON errors without changing scene or history.

The renderer projects radiance into nine real spherical-harmonic bands (27 RGB coefficients) using four fixed Gauss–Legendre latitudes and sixteen uniform longitudes. Diffusion uses the corresponding cosine-lobe convolution; reflections and path miss rays evaluate radiance in fixed direction order. Coefficients are runtime-only and never written to scene.json. Scenes without an `hdri` extension keep their previous options and bytes.

**Limit:** this is deterministic low-frequency L2 environment lighting with 64 nearest-texel projection samples, not sharp mirror reflections, importance sampling, portal lights, or a full radiance cache. Raster background pixels remain the existing solid background; path-traced miss rays use the HDRI.

### Milestone 18 proof

![HDRI environment lighting proof](proof/milestone-18-hdri.png)

This 640×420 SSAA 2 perspective ACES render lights matte and metallic spheres with a checked-in 64×32 Radiance map containing sky, ground, cool fill, and a bright sun. Two fresh CLI/RPC workflows and a repeat render produced byte-identical scene JSON, HDR input, and render PNG. Render SHA-256: `5e661179ae7b286f19bb3e8578216de87fd36a34ebac38a523ebb4f799ad2602`; scene SHA-256: `805b80de9ffda7c4bf5c8a99e33389e0b32502c28d20e67a4fa1ceecac5abdc1`; HDR SHA-256: `0cd444d65d7d503b0d62154389115142785fe200adf0b34da4004ba99d58f5d3`. The reproducible inputs are [proof/milestone-18-hdri.scene.json](proof/milestone-18-hdri.scene.json) and [proof/milestone-18-hdri.hdr](proof/milestone-18-hdri.hdr). Blood checks pass with 486/486 tests; MCP unit tests pass 11/11, and the HDRI MCP integration verifies independent workflows, repeat bytes, atomic errors, and legacy-state restoration.

## Render layers, passes and compositing

`render-layers` renders named object layers and an ordered composite in one call, without mutating scene.json or history. The JSON `data` object accepts `layers: [{ name, objects, passes }]`, optional `composite: [{ layer, opacity, mode }]`, and optional `background` (`#rrggbb` or `null`). Layer names are unique and filename-safe; objects must exist. Parents and other hidden objects remain available for transforms and shadow casting even when they are not visible in that layer.

```powershell
.\blender.exe render-layers --data $layersJson --out layers --width 640 --height 420 --ssaa 2 --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"render_layers","params":{"out":"layers","width":640,"height":420,"ssaa":2,"data":{"layers":[{"name":"hero","objects":["cube1"],"passes":["combined","depth","normal","mask"]}],"composite":[{"layer":"hero"}],"background":"#101820"}}}' | .\blender.exe serve --dir .
```

MCP uses `scene_render_layers` with the same `data`, camera, dimension, SSAA, shadow, and output-prefix controls. Every layer/pass is rendered in memory before any output is written. Files are named `<prefix>-<layer>-<pass>.png`, followed by `<prefix>-composite.png`; the response lists every output.

Passes are `combined` (alias `beauty`), `depth`, `normal`, `emission` (alias `emit`), and `mask` (alias `alpha`). Depth is normalized against the shared full-scene camera range, normals are encoded as `0.5 + 0.5*n`, emission is base color times emission, and mask is white with coverage in alpha. Every filtered render uses the same full-scene camera, depth range, bounds, and shadow casters, so layers remain pixel-aligned and cross-layer shadows are preserved. Transparent backgrounds receive deterministic straight-alpha SSAA resolve.

Composite entries run in declaration order with `over` or `add` and opacity 0..1. If omitted, layers composite in declaration order with opacity 1. A composited layer must include `combined`. Integer alpha equations make `over` and additive output byte-deterministic; transparent black is used when no background is supplied.

**Limit:** passes use the CPU rasterizer, not path tracing. Layer outputs disable refraction, bloom, and fog postprocessing, and total work is capped at 16,000,000 samples. This is an ordered layer compositor, not Blender's complete node-based compositor.

### Milestone 19 proof

![Render-layer composite proof](proof/milestone-19-layers.png)

This 640×420 SSAA 2 perspective ACES composite uses ground, matte, metal, and additive glow layers with cross-layer shadows. Representative [depth](proof/milestone-19-depth.png), [normal](proof/milestone-19-normal.png), [emission](proof/milestone-19-emission.png), and [mask](proof/milestone-19-mask.png) passes are included; debug passes have transparent backgrounds. Two fresh CLI workflows and a repeat composite produced byte-identical scene JSON and all 14 pass/composite PNGs. Composite SHA-256: `5f1d839d1beda7d39d5d4588de7a30783381972bd0e223fb8a495721721406a4`; scene SHA-256: `86af3df14b423ec24f95bc921ccbfcdbdfa7919a17f7a6cf9c6ef28e9d1ee612`; layer config SHA-256: `3939acb3df4312b99bd42b5af25807f538a4650655297ce09593c70dbd77e030`. Reproduce with [proof/milestone-19-layers.scene.json](proof/milestone-19-layers.scene.json) and [proof/milestone-19-layers.json](proof/milestone-19-layers.json). Blood checks pass with 491/491 tests, including exact alpha pixels and shadow-enabled full-scene alignment in both projections; MCP unit tests pass 11/11, and the layer MCP integration verifies eight outputs across two independent workflows.

## Deterministic video sequencer

`sequence-render` evaluates a timeline in one call and writes numbered PNG frames, an uncompressed 24-bit AVI, and a JSON manifest without mutating scene.json or history. Timeline JSON accepts `fps` (1..60), inclusive `start`/`end`, `width`/`height` (1..512), `background`, and up to 16 `clips`. Clip kinds are `scene` (the current scene and its animation), `color` (solid `#rrggbb`), and `image` (a relative PNG). Every clip has an inclusive frame range, opacity 0..1, and optional `fade_in`/`fade_out` in frames.

```powershell
.\blender.exe sequence-render --data $timelineJson --out sequence --ssaa 1 --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"sequence_render","params":{"out":"sequence","data":{"fps":24,"start":0,"end":23,"width":256,"height":192,"clips":[{"name":"scene","kind":"scene","start":0,"end":23}]}}}' | .\blender.exe serve --dir .
```

MCP uses `scene_sequence_render` with the same timeline `data`, output prefix, view/projection, SSAA, and shadow controls. Outputs are `<prefix>-000000.png` (six-digit frame number), `<prefix>.avi`, and `<prefix>.json`. Manifest media paths are relative to the scene directory, so moving a project does not change its bytes. All image inputs are loaded before rendering; missing or malformed inputs return clean JSON errors before output writing.

Scene strips sample keyframes, rig/physics poses, wave features, and particles at each timeline frame while reusing one base-scene camera and bounds, preventing orthographic camera pumping. PNG strips use deterministic nearest-neighbor scaling. Clips composite in declaration order with fixed-point opacity and fades; fade endpoints have zero weight. The AVI writer emits deterministic bottom-up BGR rows, row padding, `hdrl`/`movi`/`idx1` chunks, and one index entry per frame.

**Limit:** scene strips are CPU raster only and disable refraction, bloom, fog, path tracing, and temporal blur. Image strips support PNG only and stretch to the timeline dimensions. AVI is uncompressed video without audio or codecs. The sequencer caps work at 240 frames, 4,000,000 total pixels, and 24MB of raw frame data.

### Milestone 20 proof

![Deterministic video sequencer proof](proof/milestone-20-sequence.png)

This 256×192, 24 fps, 24-frame sequence moves and rotates a cube from left to right with a warm fade and short blue flash. [First](proof/milestone-20-first.png) and [last](proof/milestone-20-last.png) frames are included alongside the [uncompressed AVI](proof/milestone-20-sequence.avi), which `file` identifies as RIFF AVI at 256×192 and approximately 24 fps. Two fresh CLI workflows and a repeat render produced byte-identical frames, AVI, manifest, and scene JSON. Mid-frame SHA-256: `a8957c03121b5991eb03d71067e9ebdba4e537a3eebd7908447cd8bcab48b24c`; AVI SHA-256: `f17c62ebd0f8a4461a34c655c1cbfe71cf657edecb6b11a94b5ec2ce39dddebb`; scene SHA-256: `d7822596176d1fc9b784a4122c21b8d29030da441934d54193ab100fb80200ab`; timeline SHA-256: `d22fc71e34dc83b68237e856524c77f01c820abea83fc95278523a98f0f1c7d3`. Reproduce with [proof/milestone-20-sequence.scene.json](proof/milestone-20-sequence.scene.json) and [proof/milestone-20-timeline.json](proof/milestone-20-timeline.json). Blood checks pass with 496/496 tests, including exact fades, PNG scaling, AVI binary layout, and animated scene strips; MCP unit tests pass 11/11, and the sequencer MCP integration verifies independent frames, AVI, and portable manifest bytes.

## Grease-pencil-style 2D animation

`grease-render` evaluates normalized 2D stroke keyframes in one call and writes numbered PNG frames plus a JSON manifest without mutating scene.json or history. The JSON `data` object accepts inclusive `start`/`end`, `width`/`height` (1..512), and 1..16 `strokes`. Each stroke has a unique filename-safe `name`, `#rrggbb` `color`, pixel `width` (>0..64), `opacity` (0..1), `linear` or `smoothstep` easing, and 1..64 increasing keys. Keys contain 2..256 `[x,y]` points in the 0..1 range and optional opacity; every key in a stroke keeps the same point count.

```powershell
.\blender.exe grease-render --data $greaseJson --out grease --ssaa 1 --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"grease_render","params":{"out":"grease","data":{"start":0,"end":23,"width":256,"height":192,"background":"#101820","strokes":[{"name":"line","color":"#00e5ff","width":2,"keys":[{"frame":0,"points":[[0.1,0.5],[0.9,0.5]]},{"frame":23,"points":[[0.1,0.8],[0.9,0.8]]}]}]}}}' | .\blender.exe serve --dir .
```

MCP uses `scene_grease_render` with the same `data`, output prefix, view/projection, SSAA, and shadow controls. Outputs are `<prefix>-000000.png` (six-digit frame number) and `<prefix>.json`; manifest media paths are relative to the scene directory. With no `scene` flag, the background is transparent by default or a solid `background` color, and no 3D scene is required. With `scene: true`, the current animated scene is the background and at least one object is required; `background` and `scene` are mutually exclusive.

Strokes use fixed-order capsule coverage with round caps. Maximum coverage across each stroke's segments is applied before one straight-alpha blend, preventing dark self-overlap joints. Scene backgrounds reuse fixed base-scene camera/bounds while sampling animation, wave features, rig/physics poses, and particles. All frames complete in memory before outputs are written, so validation and render failures return clean JSON errors without partial frame sets.

**Limit:** this is a deterministic normalized-polyline 2D renderer, not pressure-sensitive brushes, fills, or Blender's complete grease-pencil stack. Scene backgrounds are CPU raster only and disable refraction, bloom, path tracing, and temporal blur. Work is capped at 240 frames and 4,000,000 total pixels.

### Milestone 21 proof

![Grease-pencil animation proof](proof/milestone-21-grease.png)

This 256×192, 24-frame scene-backed animation moves and rotates a cube while a cyan smoothstep orbit bends, a yellow underline fades, and a magenta spark travels and pulses. [First](proof/milestone-21-first.png) and [last](proof/milestone-21-last.png) frames are included. Two fresh CLI workflows and a repeat render produced byte-identical scene JSON, input, manifest, and all 24 PNGs. Mid-frame SHA-256: `840841bf663fdb8f66fb5ecef9999472306cc83d2b218a1598ba5c45623f8846`; first-frame SHA-256: `0b1014a8a244389dd429b5619a6c9cabcae607c1d2cbd4559e15fa04e4a5d7fd`; last-frame SHA-256: `dbd90d085f7c4305bcf2d56bff64a84e985a2d1abd6bdddd0fb82352d8bac3ef`; manifest SHA-256: `81bfd65da554e87a1bd3106765243a6211ee05e716d0ffd45ec8ed52501558ef`; scene SHA-256: `233b37adbae4b55c1beb5a32db25082ef9bfe97708b4c41c4cfbc6c24f2c2d7b`; input SHA-256: `d09d717da685b688e062756bf75c3af7a0a4d3b2003ced4b05419df8f68faab9`. Reproduce with [proof/milestone-21-grease.scene.json](proof/milestone-21-grease.scene.json), [proof/milestone-21-grease.json](proof/milestone-21-grease.json), and [proof/milestone-21-grease-manifest.json](proof/milestone-21-grease-manifest.json). Blood checks pass with 501/501 tests, including exact capsule/alpha pixels, easing, self-overlap, portable manifests, animated backgrounds, and RPC atomicity; MCP unit tests pass 11/11, and the grease MCP integration verifies two independent workflows, repeat bytes, and atomic errors.

## Deterministic asset browser

`asset-index` scans a project in one call and writes a portable JSON index plus fixed-size PNG thumbnails without mutating scene.json or history. The JSON `data` object accepts `root` (default `.`), `out` (default `asset-browser`), `recursive` (default `true`), and thumbnail `width`/`height` (16..256, default 96). Roots and outputs must be relative to `--dir` and cannot contain `..`; `root` and `out` must differ.

```powershell
.\blender.exe asset-index --data $assetJson --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"asset_index","params":{"data":{"root":".","out":"asset-browser","recursive":true,"width":128,"height":128}}}' | .\blender.exe serve --dir .
```

MCP uses `scene_asset_index` with the same `data` and `dir`. Supported inputs are `scene.json`/`*.scene.json`, OBJ, ASCII FBX, ASCII USDA/USD, supported uncompressed BLEND meshes, and PNG. Hidden files/directories, symlinks, unsupported formats, and the output directory itself are skipped. Entries are sorted by normalized relative `/` path and record kind, source bytes, SHA-256, object/triangle counts or source-image dimensions, and a scene-relative thumbnail path. Outputs are `<out>/index.json` and `<out>/thumbnails/000000.png` upward.

Mesh and scene previews use a fixed orthographic iso camera and fixed ACES lighting with the asset's own geometry, materials, lights, and textures; scene cameras and HDRI are not used. PNGs use deterministic nearest-neighbor contain scaling, straight-alpha compositing, and a dark letterbox. Every source and preview is processed in memory before any output is written, so invalid assets return clean JSON errors without a partial index.

**Limit:** scans cap at 64 supported assets, 4,096 visited entries, 16 recursion levels, 16MiB per source, 64MiB total source bytes, 4M pixels per source PNG, and 4M total thumbnail pixels. This is a deterministic file indexer/preview browser, not a cloud asset service or a thumbnail cache with filesystem-watcher invalidation.

### Milestone 22 proof

![Scene asset thumbnail](proof/milestone-22-assets/browser/thumbnails/000001.png)

The self-contained [proof project](proof/milestone-22-assets/) contains a scene, its OBJ export, a 256×192 PNG render, the generated [index](proof/milestone-22-assets/browser/index.json), and three 128×128 thumbnails: [PNG](proof/milestone-22-assets/browser/thumbnails/000000.png), [scene](proof/milestone-22-assets/browser/thumbnails/000001.png), and [OBJ](proof/milestone-22-assets/browser/thumbnails/000002.png). Two fresh CLI workflows and a repeat index produced byte-identical sources, index, and thumbnails. Index SHA-256: `5395205335694f2c1c48ca556bfaca5a8553035ab331be057734969347d0b2fc`; scene thumbnail SHA-256: `eef1335c7d0efc136fc3a18ddb49b398214b84401e1e9ec5c951b1d45c0a3e60`; source scene SHA-256: `7a0cc9bc69b2ee12eb7a20b0dda921e8a02fa20ee71a18ffc8cf5be4203f4d47`. Blood checks pass with 506/506 tests, including exact PNG scaling/alpha, geometry metadata, recursion, portable independent-root indexes, output exclusion, and RPC atomicity; MCP unit tests pass 11/11, and the asset MCP integration verifies independent workflows, repeat bytes, and unchanged scene/history.

## Local file-based collaboration

`collab` coordinates full-scene collaboration through a local shared JSON file; it never starts a listener, tunnel, relay, or network service. The JSON `data` object accepts `action: "publish" | "sync" | "status"`, a local relative `shared` path (default `shared`, with sibling paths such as `../shared` allowed), `author`, `operation`, and `base_revision`.

```powershell
.\blender.exe collab --data '{"action":"publish","shared":"../shared","author":"alice","operation":"op-001","base_revision":0}' --dir ./alice --json
.\blender.exe collab --data '{"action":"sync","shared":"../shared","author":"bob"}' --dir ./bob --json
'{"jsonrpc":"2.0","id":1,"method":"collab","params":{"data":{"action":"status","shared":"../shared"}}}' | .\blender.exe serve --dir ./alice
```

MCP uses `scene_collab` with the same `data` and `dir`. Publish takes an atomic `.lock` directory, requires `base_revision` to equal the current shared revision, writes `<shared>/state.json` by temporary-file rename, and records the local revision/hash in `.collab.json`. Sync fast-forwards only a clean or canonical-empty local scene, writes a deterministic backup under `.collab/backups/` when replacing different local bytes, and never mutates undo history. Status reports local/shared revisions and hashes plus `dirty` and `conflict` without writing files.

Stale publishes, ahead locals, lock contention, hash tampering, and dirty divergence return JSON error code `conflict`. Dirty sync preserves both complete scenes and their revisions/hashes under `.collab/conflicts/`; after reviewing them, the agent can publish the chosen local scene with the new `base_revision` and sync the other user. Shared state carries its own SHA-256 and is validated before use. The MCP bridge also isolates delayed process-exit events by directory generation, so switching between collaborators cannot reject the next user's call.

**Limit:** this is optimistic concurrency for full scenes on trusted local/shared filesystems, not live multi-user sessions, authentication, CRDTs, or field-level merges. A crashed publisher can leave `.lock` behind; remove it only after confirming no publisher is active. The shared file is authoritative if a local metadata write fails after a successful publish.

### Milestone 23 proof

![Resolved collaboration scene](proof/milestone-23-collab.png)

Two users converge at revision 3: Alice publishes the initial scene, Bob syncs and adds a sphere, a divergent sync preserves [both conflict scenes](proof/milestone-23-conflict.json), Bob publishes the resolved local scene, and Alice fast-forwards. The [shared state](proof/milestone-23-shared-state.json) and [final status](proof/milestone-23-status.json) have matching scene hash `30981bd600269e80fdf21fff4a220916526f194c793f3b4ab74bbc025e93bdad` with `dirty:false` and `conflict:false`. Two fresh CLI workflows produced byte-identical state, conflict report, status, scenes, and [640×420 render](proof/milestone-23-collab.png). Render SHA-256: `23d72c8cd53248f940a983bb1e41696d574b10fd229d12b70f8fe0be7b1b20eb`; shared-state SHA-256: `efa42cadd17b05034819e82ee18e830cfd0251cc1fc4e946fd8ca9d2c285729f`; conflict SHA-256: `042eb81bd2bb0441c36a577028317a5abd31181d52710406f2a6ccdfa6c9e6ac`. The reproducible final input is [proof/milestone-23-collab.scene.json](proof/milestone-23-collab.scene.json). Blood checks pass with 511/511 tests, including independent roots, stale/lock/tamper errors, dirty resolution, and RPC contracts; MCP unit tests pass 11/11, and the two-client collaboration integration verifies identical revision-3 artifacts and unchanged history.

## Declarative plugin and add-on API

`plugin` installs and invokes local declarative action manifests; it does not load native code, evaluate scripts, or start services. Actions are `install`, `list`, `enable`, `disable`, `remove`, and `invoke`. Installation is disabled by default and writes a canonical, name-sorted `.plugins.json` registry. List is read-only, and enable/disable/remove preserve deterministic registry bytes.

```powershell
.\blender.exe plugin --data '{"action":"install","manifest":"plugin-manifest.json"}' --dir . --json
.\blender.exe plugin --data '{"action":"enable","name":"studio-helpers"}' --dir . --json
.\blender.exe plugin --data '{"action":"invoke","name":"studio-helpers","action_name":"render","input":{"out":"plugin.png"}}' --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"plugin","params":{"data":{"action":"list"}}}' | .\blender.exe serve --dir .
```

MCP uses `scene_plugin` with the same `data` and `dir`. A schema-1 manifest declares `name`, `version`, optional `description`, `permissions`, and 1..16 `actions`. Each action names an existing RPC `method`, fixed `params`, one permission, and an optional input `allow` list. Input keys outside that list fail with `permission_denied`; fixed params are preserved when input is omitted. Registry round trips preserve empty allowlists.

Permission groups are fixed: `scene.read` permits inspection/diff/history/list methods; `scene.write` permits validated scene editing and history methods; `render.write` permits render/performance-render/sequence/grease/asset/export methods; `collab.write` permits the collaboration method. `serve`, arbitrary RPC methods, undeclared permissions, and method/permission mismatches are rejected during manifest validation and again when reading the registry. Disabled invocation and override violations also use `permission_denied`. Invoked methods keep their original result envelope and failure status rather than being double-wrapped.

**Limit:** manifests are trusted local configuration, not an OS security sandbox. Allowed actions can still perform their explicit scene, file, render, export, or collaboration writes, and a local registry editor can change fixed params within the same method allowlists. The registry caps at 32 plugins, manifests at 1MiB, 16 actions per plugin, and 16 override keys per action; native dynamic libraries and arbitrary code execution are intentionally unsupported.

### Milestone 24 proof

![Plugin-rendered proof](proof/milestone-24-plugin.png)

The [manifest](proof/milestone-24-manifest.json) creates and renders the proof scene entirely through two plugin actions. Installation first returns [disabled permission denial](proof/milestone-24-disabled.json); after enable, invocation creates the scene and [640×420 render](proof/milestone-24-plugin.png), an unapproved width override returns [permission_denied](proof/milestone-24-denied.json), and [list](proof/milestone-24-list.json) reports the enabled actions. Two fresh CLI workflows produced byte-identical [registry](proof/milestone-24-registry.json), scene, responses, and PNG. Render SHA-256: `65aaf301a50df2a923bd530657219e1fc57ee2a8f6964058d2d6981576fe7254`; registry SHA-256: `b83993d0be0405d9c1e1e57dd5352f638fbeb42198d2e831cab93209f914e6c3`; scene SHA-256: `58a5ff61c2aca1a2b77236384ed756a013504e275111d8bdd249a5c9709b13cf`. The final input is [proof/milestone-24-plugin.scene.json](proof/milestone-24-plugin.scene.json). Blood checks pass with 516/516 tests, including manifest/registry validation, lifecycle determinism, fixed params, overrides, raw method errors, and RPC contracts; MCP unit tests pass 11/11, and the plugin integration verifies independent bytes, disabled defaults, denials, and removal.

## Deterministic BVH and tiled path tracing

`perf-render` is a one-call CPU performance mode for still-scene path tracing. It defaults to 256×256, `tile_size: 64`, `bvh: true`, and path tracing enabled; explicitly setting `path_tracing: false` returns a clean `invalid_params` error. The JSON `data` object accepts `tile_size` from 1 through 512 and boolean `bvh`. CLI, JSON-RPC (`perf_render` or `perf-render`), and MCP (`scene_perf_render`) expose the same render, camera, tone-mapping, lighting, bloom, and path-tracing controls.

```powershell
.\blender.exe perf-render --data '{"tile_size":64,"bvh":true}' --out perf.png --width 320 --height 240 --path_samples 4 --path_seed 42 --path_bounces 3 --denoise on --dir . --json
'{"jsonrpc":"2.0","id":1,"method":"perf_render","params":{"data":{"tile_size":64,"bvh":true},"out":"perf.png","width":320,"height":240,"path_samples":4,"path_seed":42,"path_bounces":3,"denoise":true}}' | .\blender.exe serve --dir .
```

The BVH uses leaf size at most four, deterministic centroid mergesort, longest-axis splits with fixed x/y/z tie-breaking, conservative ray/bounds epsilon, and iterative traversal. Equal-distance hits choose the smaller triangle index. Tiles run in row-major order, and each pixel derives its random seed from the fixed path seed, temporal index, and linear pixel index. Changing tile size or enabling/disabling the BVH therefore leaves PNG bytes unchanged while the response reports deterministic `tiles`, `node_tests`, and `triangle_tests` counters. This independent-pixel sample sequence is separate from the legacy sequential tracer; use `render-frame` for five-tap motion blur because `perf-render` accepts one still scene and rejects `motion_blur: true`.

**Limit:** this mode is CPU-only because Blood 0.0.28 exposes no GPU compute API. Tiling changes scheduling, not the 4,000,000-primary-sample work cap, and the counters measure intersection work rather than wall-clock speed. There is no adaptive sampling or GPU dependency.

### Milestone 25 proof

![Deterministic BVH and tiled path-tracing proof](proof/milestone-25-perf.png)

This 320×240 ACES render uses four samples, seed 42, three bounces, denoising, PBR materials, glass transmission, and deterministic bloom. Two fresh CLI workflows, a repeat render, and a fresh render from the checked-in scene produced byte-identical scene JSON and PNGs. The [accelerated 17-pixel tiles](proof/milestone-25-accelerated.json) and [linear 64-pixel tiles](proof/milestone-25-linear.json) produced the same [linear comparison PNG](proof/milestone-25-linear.png), while BVH reduced triangle tests from 704,003,350 to 8,611,486 (about 81.8× fewer). Render SHA-256: `2fd4818dca1eaa575451b5eb02ff391a30b498f74f148dc68bae033379a82549`; scene SHA-256: `c519cee272fe24ce42508185b9f653575d5b4366ecf8abf9038a6505f8057246`. The reproducible input is [proof/milestone-25-perf.scene.json](proof/milestone-25-perf.scene.json). Blood checks pass with 523/523 tests, including linear/BVH hit equivalence, equal-distance ties, conservative bounds, tile invariance, legacy PNG hash stability, default path tracing, and RPC atomicity; MCP unit tests pass 11/11, and the performance integration verifies two independent workflows, exact bytes, counters, and clean errors.

From a directory containing the proof input as `scene.json`, reproduce the accelerated render with:

```powershell
.\blender.exe perf-render --data '{"tile_size":17,"bvh":true}' --out proof.png --width 320 --height 240 --projection perspective --camera_pos 7,5,9 --look_at 0,0,0 --legacy_lighting off --tone_map aces --exposure 1.1 --ambient_intensity 0.25 --sky_color '#bfd8ff' --ground_color '#253040' --path_samples 4 --path_seed 42 --path_bounces 3 --denoise on --motion_blur off --bloom_threshold 0.8 --bloom_radius 4 --bloom_intensity 0.12 --dir . --json
```

### Milestone 26 proof

![PLY and binary STL import proof](proof/milestone-26-mesh-import.png)

This 512×384 fixed-seed path-traced render contains two cubes imported from [PLY](proof/milestone-26-source.ply) and a triangle imported from [binary STL](proof/milestone-26-binary.stl). Two fresh CLI workflows produced byte-identical source, round-trip, scene, and render artifacts; a repeat render also matched. [PLY round-trip](proof/milestone-26-roundtrip.ply) and [STL round-trip](proof/milestone-26-roundtrip.stl) are byte-identical to their sources. PLY SHA-256: `eb6b3885335dca549d153e058d701cd476e7b2902fae9715167697e26bba2ca5`; STL SHA-256: `63884b776ecdc2981c76fbaec8541793e3b30a3395847d307b5e362301a761bc`; binary STL SHA-256: `9c0681f628997478591cceb86d7ca3c7869a378df98846e5cd662106355b741d`; render SHA-256: `8f2fec6724d74c284f6b3ad35bc09a67dcde218a98759ee728129e34ef9a30c4`; scene SHA-256: `3b28707eb5104fb497bd5bc9a6ffc479bb9da90907798ae28dd24da2988f3e22`. The reproducible final input is [proof/milestone-26-mesh-import.scene.json](proof/milestone-26-mesh-import.scene.json), and all comparisons are recorded in [the verification manifest](proof/milestone-26-verification.json). Blood checks pass with 541/541 tests; MCP unit tests pass 14/14, and the mesh-import integration verifies two independent workflows, exact round-trips, binary STL, and atomic errors.

### Milestone 27 proof

![glTF import with UV textures proof](proof/milestone-27-gltf-import.png)

This 512×384 fixed-seed path-traced render shows two cubes imported from [glTF](proof/milestone-27-source.gltf), with [albedo](proof/milestone-27-albedo.png), [normal](proof/milestone-27-normal.png), and [bump](proof/milestone-27-bump.png) maps applied through their imported UVs. Two fresh CLI workflows produced byte-identical source, [round-trip](proof/milestone-27-roundtrip.gltf), scene, texture, and render artifacts; a repeat render also matched. glTF SHA-256: `92258aaa0074f76f441cbfdd5aa710f4b612d92498652b13220a32a721ea48b7`; render SHA-256: `55b8d3f96a96d2e4cc5aab79fca64818cf17ee1d950dc32e06a6b1a9ad135384`; scene SHA-256: `5b662df58b2683d1e81f05cb8b319396cb6ba5a6a66790fd228e8f693d87c365`. The reproducible final input is [proof/milestone-27-gltf-import.scene.json](proof/milestone-27-gltf-import.scene.json), and all comparisons are recorded in [the verification manifest](proof/milestone-27-verification.json). Blood checks pass with 547/547 tests, including strided accessors, uint16 and nonindexed geometry, exact shared-material/UV/PBR round-trips, and atomic errors; MCP unit tests pass 14/14, and the glTF integration verifies two independent workflows and four clean failure classes.

### Milestone 28 proof

![Deterministic weld, hole filling, and UV projection proof](proof/milestone-28-mesh-cleanup.png)

This 512×384 fixed-seed path-traced render shows an orange cube welded from a [near-duplicate OBJ](proof/milestone-28-duplicate.obj) and a blue cube closed from an [open-cube OBJ](proof/milestone-28-open-cube.obj), with planar and spherical UV projections. Two fresh CLI workflows produced byte-identical inputs, scene, history, [OBJ export](proof/milestone-28-scene.obj), and PNGs; a repeat render also matched. Render SHA-256: `44c315a092dc0a02f9fbcba78f778cb940de954341a024bde359f8712bd48bce`; scene SHA-256: `b3b6726d5ff48742c88bf319b6a979a36c311acb1d128e2c28d2089ec9b9414f`; OBJ SHA-256: `9314156cfcbdcb9d0bfd5b1fd6d42effe6e761241502b43cc08b524f5da68f7f`. The reproducible final input is [proof/milestone-28-mesh-cleanup.scene.json](proof/milestone-28-mesh-cleanup.scene.json), and all comparisons are recorded in [the verification manifest](proof/milestone-28-verification.json). Blood checks pass with 556/556 tests; MCP unit tests pass 14/14, and the mesh-cleanup integration verifies two independent workflows, epsilon forwarding, hole filling, UV projection, deterministic exports/renders, and atomic errors.

### Milestone 29 proof

![Deterministic crease sculpt brush proof](proof/milestone-29-sculpt-crease.png)

This 512×384 fixed-seed path-traced render compares an untouched orange sphere with a blue sphere edited by the `crease` brush using linear falloff. Two fresh CLI workflows produced byte-identical scene, history, [OBJ](proof/milestone-29-sculpt-crease.obj), and PNG artifacts; a repeat render and an invalid-falloff atomicity check also passed. Render SHA-256: `3c962ffd4925c8c30876cb23e939c3c37dc6f24cd827ec7a4b30ab004115b1c6`; scene SHA-256: `6796c430c6c74d6758b0280bee4851f5cb3dec22f2747043f89ff6da032d5d40`. The reproducible input is [proof/milestone-29-sculpt-crease.scene.json](proof/milestone-29-sculpt-crease.scene.json), with comparisons in [the verification manifest](proof/milestone-29-verification.json). Blood checks pass with 558/558 tests, and the crease MCP integration verifies two independent workflows, exact bytes, and atomic errors.

### Milestone 30 proof

![Proportional editing and grid snapping proof](proof/milestone-30-proportional.png)

This 512×384 fixed-seed path-traced render shows an unchanged orange baseline, a non-uniformly deformed blue cube using corner-centered linear proportional falloff, and a green cube snapped to a 0.5-unit grid. Two fresh CLI workflows produced byte-identical scene, history, [OBJ](proof/milestone-30-proportional.obj), and PNG artifacts; repeat rendering and invalid-snap atomicity checks passed. Render SHA-256: `bbaebcdd18d51461d570b23a434f42071174348fe724906fec05c2534c33a3cd`; scene SHA-256: `37085c297eb55255a4d788deebf1995cf0a4e61dfaff7d03ef134ef727df6fff`. The reproducible input is [proof/milestone-30-proportional.scene.json](proof/milestone-30-proportional.scene.json), with comparisons in [the verification manifest](proof/milestone-30-verification.json). Blood checks pass with 563/563 tests, and the proportional MCP integration verifies two independent workflows, modelling post-processing, all four snap modes, and atomic errors.

### Milestone 31 proof

![Deterministic object constraints proof](proof/milestone-31-constraints.png)

This 512×384 fixed-seed path-traced render shows copy-location, limit-distance, and track-to constraints evaluated at render time while the stored base transforms remain unchanged. The elongated purple cube makes the track-to rotation visible; the blue copy cube is offset above the orange source, and the green cube is blended halfway toward its distance clamp. Two fresh CLI workflows produced byte-identical scene, history, [OBJ](proof/milestone-31-constraints.obj), and PNG artifacts; repeat rendering and missing-reference atomicity checks passed. Render SHA-256: `5d14233d87dcff0a19d2349d4ae952d389934bfde9adc62c909ab3e69fa86385`; scene SHA-256: `daa2c607f8d4334d6b2ae8c8903411d24e0be5563c4a75b2ef0d8a6ee19b584c`. The reproducible input is [proof/milestone-31-constraints.scene.json](proof/milestone-31-constraints.scene.json), with comparisons in [the verification manifest](proof/milestone-31-verification.json). Blood checks pass with 569/569 tests, and the constraint MCP integration verifies two independent workflows, exact bytes, repeat rendering, dependency-cycle rejection, and atomic missing-reference errors.

### Milestone 32 proof

![Nested collection visibility proof](proof/milestone-32-collections.png)

This 512×384 fixed-seed path-traced proof compares the hidden result above with the [all-visible render](proof/milestone-32-collections-visible.png). The orange object belongs to `root`, the blue object to its nested `child`, and the green object to `other`; hiding `root` inherits through `child` and leaves only the green cube visible. Membership moves remove objects from their previous collection, and rendering never rewrites stored visibility or transforms. Two fresh CLI workflows produced byte-identical scene, history, [OBJ](proof/milestone-32-collections.obj), visible PNG, hidden PNG, and repeat PNG artifacts. Hidden render SHA-256: `ac5974971a48b6406f76720601845854ce328e4da6602f097575b261235f6c07`; visible render SHA-256: `cdc146d84a5945637ebf5c9471ad36428fe39559b5bc99904838f53ea28554a9`; scene SHA-256: `1f4545ea9bc4b43d2abee0b5aff7fe89da94a7426dd436b0a0851a68be283104`. The reproducible input is [proof/milestone-32-collections.scene.json](proof/milestone-32-collections.scene.json), with comparisons in [the verification manifest](proof/milestone-32-verification.json). Blood checks pass with 575/575 tests, and the collection MCP integration verifies two independent workflows, nesting, moves, inherited raster/path visibility, and atomic errors.

### Milestone 33 proof

![Procedural shader channels and Fresnel proof](proof/milestone-33-shader-graph.png)

This 384×288 fixed-seed path-traced render shows a checker/noise procedural cube with linked metallic, roughness, emission, alpha, and transmission maps, alongside matched plain and view-dependent Schlick-Fresnel spheres. The right sphere has a clearly brighter grazing-angle rim. A [raster comparison](proof/milestone-33-shader-graph-raster.png) is also included. Two fresh CLI workflows produced byte-identical scene, history, [OBJ](proof/milestone-33-shader-graph.obj), path PNG, raster PNG, and repeat artifacts. Path render SHA-256: `afa3febcebdb5cc6608997313184747f061d515704c9c49498452de2e511906d`; raster SHA-256: `b9aa7f8a86632b51ee3d2f08ce488113f52075236144b455af442224f934cf30`; scene SHA-256: `0b665505970ef0e643ce5ed14ee70d998c0d8a64e8b1c9eac39009dd767c7279`. The reproducible input is [proof/milestone-33-shader-graph.scene.json](proof/milestone-33-shader-graph.scene.json), with comparisons in [the verification manifest](proof/milestone-33-verification.json). Blood checks pass with 580/580 tests, and the shader MCP integration verifies two independent workflows, exact raster/path bytes, reloadable channel maps, and atomic errors. Graph texture nodes are procedural; PNG image textures remain available through the existing material texture mapping.

## Verbs

| Verb | Purpose |
|---|---|
| `new` | Create an empty scene |
| `add <kind>` | Add a `cube`, `sphere`, `cylinder`, `cone`, `pyramid`, `plane`, `capsule`, `lathe`, `torus`, `curve`, `text` or `metaball` (torus takes `--major-radius`/`--minor-radius`, `--segments`, `--rings`), with optional TRS, truecolor, PBR/refractive materials and PNG albedo/normal/bump texture controls |
| `op <target> <op>` | `transform`, `proportional`, `extrude`, `solidify`, `subdivide`, `subsurface`, `decimate`, `knife`, `loopcut`, `bevel`, `weld`, `fill_holes`, `uv`, `material`, `color` or `boolean`; proportional edits accept `center`/`radius`/`falloff`, transforms accept `snap`/`snap_target`/`grid`, `weld` accepts `epsilon`, `uv` accepts `mode`/`axis`, `material` accepts PBR/refraction and PNG texture options, and `boolean` accepts `mode`, `with`, `resolution` |
| `import <file>` | Import OBJ, ASCII PLY, ASCII/binary STL, glTF 2.0 with embedded buffers, ASCII FBX, ASCII USDA/USD, or uncompressed little-endian BLEND classic mesh data with atomic undoable additions |
| `light` | Set directional light name, direction, intensity, truecolor and shadows |
| `particle set\|list\|delete [name]` | Set, list or delete deterministic point/sphere/box/surface particle emitters |
| `rig set\|skin\|pose\|ik` | Edit bones, skin weights and pose keys, or solve deterministic two-bone IK |
| `physics body\|cloth\|bake <node>` | Configure fixed-step rigid bodies or pinned cloth, or bake a rigid body to linear transform keyframes |
| `wave <feature> set\|list\|delete [name]` | Atomically configure versioned feature extensions; currently `constraint`, `collection`, `fog`, `hair`/`fur`, `ocean`, `geometry`, `shader`, `sculpt`, source-preserving `retopo`, UV `paint`, and image-based `hdri` lighting |
| `inspect` | Report bounds, counts, topology flags and overlap warnings |
| `snapshot <name>` / `snapshot list` | Save or list named scene snapshots |
| `rollback <name>` | Restore a snapshot |
| `keyframe set\|list\|delete <node> [frame]` | Set, list, or delete per-node transform keys with optional track easing and loop mode; `set` also patches `--metallic`/`--roughness`/`--alpha` material channels (0..1) |
| `render` | Software-render a view to PNG with camera, SSAA, shadows, tone mapping, deterministic bloom, or opt-in fixed-seed path tracing with denoising and depth of field; default 512×512, SSAA 2 |
| `perf-render` | Render a still scene with deterministic independent-pixel tiles and optional BVH acceleration; defaults to 256×256, 64-pixel tiles, BVH on, and path tracing on, and returns intersection counters |
| `render-layers` | Render named object layers to combined/depth/normal/emission/mask PNGs and an ordered over/add composite from one `--data` call |
| `sequence-render` | Render scene/color/PNG timeline clips with opacity and fades to numbered PNGs, deterministic raw AVI, and a portable JSON manifest |
| `grease-render` | Render keyframed 2D strokes with linear/smoothstep easing, round caps, opacity, and transparent/color/current-scene backgrounds to numbered PNGs and a portable JSON manifest |
| `asset-index` | Recursively index scene/OBJ/FBX/USD/BLEND/PNG assets with SHA-256 metadata and deterministic fixed-size PNG thumbnails from one `--data` call |
| `collab` | Publish, sync, or inspect local file-based scene collaboration with optimistic revisions, atomic shared state, and deterministic dirty-conflict preservation |
| `plugin` | Install, list, enable, disable, remove, or invoke declarative local plugins with validated manifests, explicit permissions, and fixed RPC action allowlists |
| `render-frame <frame>` | Sample animation tracks, rig poses, physics, and particle ages, then render without mutating scene or history; path mode also supports five-tap motion blur |
| `export` | Write deterministic OBJ, embedded-buffer glTF 2.0, ASCII PLY/STL/FBX/USDA; explicit `--format` wins, then extension |
| `serve` | JSON-RPC over stdin/stdout |

Global options: `--json`, `--dir DIR`, `--max-tris N`. Operation parameters may be written as bare `key=value`, e.g. `op cube1 transform pos=1,0,0`.

## Output contract

Under `--json`, every verb prints one envelope, including on failure:

```json
{"ok":true,"data":{},"error":null,"scene_summary":{"objects":2,"total_tris":144,"max_tris":200000}}
```

```json
{"ok":false,"data":null,"error":{"code":"not_found","message":"no object named 'ghost'"},"scene_summary":null}
```

Exit codes: `0` success, `1` operational failure, `2` usage error.

Scene state persists at `<dir>/scene.json`, so separate invocations share a scene. Snapshots are stored under `<dir>/.snapshots/`; undo/redo history is stored separately at `<dir>/.history.json`.

## Side-pane Studio UI (MCP App)

`mcp-app/` ships an [MCP App](https://github.com/modelcontextprotocol/ext-apps) (SEP-1865) wrapping `blender.exe serve` so users can watch their agent build in real time inside the agent app's side pane (or inline / full-page sidebar).

It displays:
- Live rendered PNG preview with **`iso` / `front` / `side` / `top`** camera switching and **`256` / `512` / `768`** resolution toggles
- Triangle budget meter (`total_tris / max_tris`)
- Interactive object list with vertex/triangle/edge counts, local/world AABBs, and `watertight` / `oriented` / `manifold` badges; selection stays synced to a viewport XYZ reticle
- A timeline scrubber with key markers that loads tracks through `keyframe_list` and previews frames through non-mutating `render_frame` calls
- Material and active-light editors backed by the existing `op` and `light` RPC methods, with clean envelope errors shown inline
- An inspect-warnings panel for existing overlap, boundary, orientation, manifold, and invalid-parent-graph output
- Pairwise AABB **overlap warning** banners
- Quick **Snapshot / Rollback** controls and live agent activity feed

The studio is a human verification surface only. It never writes `scene.json` directly: every mutation goes through the kernel RPC envelope, and timeline previews leave both the saved scene and history byte-identical.

To build and use locally with Antigravity:

```powershell
cd mcp-app
npm ci
npm run check   # builds dist/viewport.html and runs the Node tests

# Optional real MCP -> kernel integration (requires a built binary):
$env:BLOOD_BLENDER_BIN = "..\blender.exe"
npm run test:integration
```

Register `mcp-app/server.mjs` in a plugin's `mcp_config.json` (with `BLOOD_BLENDER_BIN` and `BLOOD_BLENDER_DIR` pointing at your `blender.exe` and workspace directory), then open **Blood Blender** from the side pane **+** menu or ask your agent to call `open_viewport`.

## End-to-end proof

[`PROOF.md`](PROOF.md) is generated from a successful local run and contains measured scenario triangle counts, artifact SHA-256 hashes, error contracts, inspect warnings, and Blood/Node test counts. The runner executes the real CLI and JSON-RPC surface twice from clean directories and hard-fails on the first differing artifact. It uses no network, clocks, or randomness.

```powershell
blood build -o blender
node proof/run-proof.mjs --binary ./blender
```

The proof covers batch scene creation and patching, layout, booleans, animation frames, OBJ/glTF/PLY/STL export, OBJ re-import, snapshot/rollback, undo/redo, invalid-request atomicity, and overlap/non-manifold/parent-cycle inspection. It also runs the complete Blood and Node test suites before regenerating the report.

## Group A render

![Deterministic grid layout with truecolor cube, cone, pyramid and sphere](artifacts/group-a-grid.png)

This 512×512 render was produced headlessly with three RPC calls: `create_scene`, `auto_layout`, and `render`. Repeating the same requests produces byte-identical scene JSON, history, and PNG output.

## Group B render

![Directional shadows, metallic and rough materials, smooth specular highlights and an emissive pyramid](artifacts/group-b-lighting.png)

This 512×512 SSAA 2 render uses one `create_scene` call followed by two `render` calls (shadows on and off). It contains five objects, five materials, one directional light, and 1,078 triangles. The lighting PNG SHA-256 is `1ae240928a2e79c6b4800a42f9bed68b06b1a3253af498a3d4c164f7d63d0a89`; the shadows-off comparison is `3586dc8c94da43cb5b5ab284dbb0f0554240c03b198db6a218c843464fff632d`. Two fresh runs produced byte-identical responses, scene JSON, history, and both PNG files.

## Group C render

![Capsule, closed lathe and deterministic voxel boolean union](artifacts/group-c-geometry.png)

This 512×512 SSAA 2 render uses `create_scene`, one boolean `op`, a `scene_patch` that removes the original operand, and `render`. The final scene has four objects and 2,234 triangles: capsule 576, lathe 256, boolean union 1,424, and ground 2. Capsule, lathe and boolean results all inspect as watertight and manifold with zero boundary edges. PNG SHA-256 is `d06510e0b365e6cca3417df0855a3bb0db6cf2b367e50e833b1765d7093644ea`. Two fresh runs produced byte-identical responses, scene JSON, history, and PNG.

## Group E render

![Smoothstep-animated cube at frame 12 over a shadowed ground plane](artifacts/group-e-motion.png)

This 512×512 SSAA 2 render uses two transform keyframes at frames 0 and 24 with `smoothstep` easing and `pingpong` looping, then samples frame 12 through `render-frame`. PNG SHA-256 is `5f63cff17278ac7ee5ff5d4dc514485cd7568a19b9ebd0e662c8316d848cbecc`. Repeated native renders produced byte-identical responses, scene JSON, history, and PNG; the stored base pose remained unchanged.

## Known limitations

- Fog is a normalized screen-space approximation, not depth-buffered participating media with light scattering.
- Hair/fur uses capped deterministic tube strands, not groomed curves or hair dynamics.
- Ocean is a four-component directional-wave surface, not CFD, spray, or a conservative water-volume solver.
- Geometry graphs support a fixed deterministic mesh-op subset, not Blender fields, instances, or node groups.
- Shader graphs bake fixed UV textures with constant PBR channels, not a dynamic per-ray shader VM or OSL.
- Sculpt brushes edit existing vertices only, without dynamic topology or multiresolution masks.
- Retopology is voxel extraction plus smoothing/decimation, not edge-flow quad layout; decimation is capped at 4096 input triangles.
- Texture painting edits UV PNG texels only; stroke deletion and scene undo/redo do not restore earlier image bytes.
- HDRI uses low-frequency L2 spherical harmonics and 64 projection samples; raster backgrounds stay solid and reflections are not sharp mirror lookups.
- Render layers are raster-only, disable refraction/bloom/fog in pass outputs, and cap total work at 16M samples; compositing is ordered over/add rather than a full node graph.
- The sequencer is raster-only, stretches PNG clips, and writes uncompressed silent AVI with 240-frame/4M-pixel/24MB caps rather than compressed audio-video codecs.
- Grease pencil supports normalized polyline strokes with round caps and linear/smoothstep keys, not pressure-sensitive brushes, fills, or Blender's full 2D animation stack; scene backgrounds are raster-only and total work is capped at 240 frames/4M pixels.
- The asset browser indexes scene/OBJ/FBX/USD/BLEND/PNG files only, uses fixed iso previews rather than each scene's camera/HDRI, and caps scans at 64 assets/4096 entries/64MiB sources/4M thumbnail pixels; other formats are ignored.
- Collaboration is local-file optimistic concurrency for full scenes, not live sessions, CRDTs, or field-level merges; a crashed publisher can leave `.lock` behind for manual removal after confirming no publisher is active.
- Plugins are declarative RPC aliases, not native add-ons or an OS sandbox; trusted local manifests can still perform their explicitly allowed scene/render/collab writes, and registry editors can change fixed params within those allowlists.
- `perf-render` is CPU-only, uses an independent-pixel sample sequence rather than the legacy sequential tracer, and supports one still scene without motion blur; Blood 0.0.28 exposes no GPU compute API, and intersection counters are not wall-clock benchmarks.
- Proportional editing uses mesh-local TRS deltas and radial weights without selection masks. Snapping compares target geometry in the edited node's local space and does not bake target object transforms; world-space/parent-relative snapping remains a parity gap.
- Mesh cleanup caps weld/hole-fill/UV inputs at 4,096 vertices and 4,096 triangles. Weld keeps the first representative and UV; hole filling uses deterministic fan triangulation rather than general concave-polygon triangulation, and UV box projection depends on the existing vertex normals.
- PLY import accepts ASCII 1.0 only. glTF import accepts JSON 2.0 with embedded buffers, but not GLB, external buffers, sparse accessors, transforms/hierarchies, or multi-primitive meshes; binary STL imports and re-exports as deterministic ASCII STL.
- Voxel booleans (`boolean.apply` and `op <target> boolean`) remesh at a chosen resolution. They are deterministic and closed for solid operands but not an exact B-rep; cell and triangle budgets can reject dense requests.
- Scenes are capped at 200,000 triangles by default (`--max-tris` overrides).
- `BudgetExceeded.wanted` reports the projected triangle count, saturating at `u64` max for extreme subdivision requests.
- `blood lint` still reports 36 pre-existing `silent_catch` / `empty_catch_swallow` / `unwired_export` warnings and `large_copy_struct` advice. Group E adds no new findings; Group D resolved one existing `run_export` `silent_catch` warning, Group C resolved one `boolean.apply` warning, and Group A removed four existing `silent_catch` warnings.
