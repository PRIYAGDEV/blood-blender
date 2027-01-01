# blood-blender

A headless, deterministic 3D modelling and scene kernel written in [Blood](https://github.com/anomalyco/blood) 0.0.28. It is driven entirely by a command line interface and by newline-delimited JSON-RPC 2.0, so an AI agent can build, inspect, render and export scenes without a GUI.

Everything is deterministic: the same commands produce byte-identical JSON, PNG and OBJ output. There is no GUI, no FFI and no GPU — rendering is a pure-CPU software rasterizer.

Blood itself is pre-alpha with no backward compatibility before 1.0. This project pins compiler version 0.0.28.

## Requirements

- Blood 0.0.28 (`blood` on PATH)
- LLVM/Clang 16 or newer, including `lld-link`, plus the MSVC build tools and Windows SDK

If `clang` is not on PATH, point the compiler at it:

```powershell
$env:BLOOD_CC = "$env:LOCALAPPDATA\Programs\LLVM\bin\clang.exe"
```

## Build and test

```powershell
blood check
blood test      # 135 tests
blood build     # produces blender.exe
```

## Quickstart

```powershell
.\blender.exe new --dir . --json
.\blender.exe add cube --name cube1 --size 2 --dir . --json
.\blender.exe add cylinder --name cyl1 --radius 0.8 --height 3 --dir . --json
.\blender.exe op cube1 transform pos=1,0,0 --dir . --json
.\blender.exe op cube1 subdivide levels=1 --dir . --json
.\blender.exe inspect --dir . --json
.\blender.exe render --view iso --out iso.png --dir . --json
.\blender.exe export --out out.obj --dir . --json
```

`inspect` reports each object's AABB, world AABB, vertex/triangle counts, watertight/oriented/manifold flags, and pairwise AABB overlap warnings.

## JSON-RPC

`serve` reads one JSON-RPC 2.0 request per line on stdin and writes one response per line on stdout. Methods mirror the CLI verbs.

```powershell
'{"jsonrpc":"2.0","id":1,"method":"add","params":{"kind":"cube","name":"box","size":2}}',
'{"jsonrpc":"2.0","id":2,"method":"inspect","params":{}}' | .\blender.exe serve --dir .
```

Each `result` is the same envelope the CLI prints. Errors use the standard codes: `-32700` parse error, `-32600` invalid request, `-32601` method not found, `-32602` invalid params. Notifications (no `id`) are executed but not answered.

## Verbs

| Verb | Purpose |
|---|---|
| `new` | Create an empty scene |
| `add <kind>` | Add a `cube`, `sphere`, `cylinder` or `plane` |
| `op <target> <op>` | `transform`, `extrude`, `subdivide` or `bevel` an existing object |
| `inspect` | Report bounds, counts, topology flags and overlap warnings |
| `snapshot <name>` / `snapshot list` | Save or list named scene snapshots |
| `rollback <name>` | Restore a snapshot |
| `render` | Software-render a view (`front`, `side`, `top`, `iso`) to PNG |
| `export` | Write a Wavefront OBJ file |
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

Scene state persists at `<dir>/scene.json`, so separate invocations share a scene. Snapshots are stored under `<dir>/.snapshots/`.

## Known limitations

- Voxel booleans (`boolean.apply` in the library) remesh at a chosen resolution. They are watertight and deterministic but not an exact B-rep. They are not exposed as a CLI `op`.
- Scenes are capped at 200,000 triangles by default (`--max-tris` overrides).
- `BudgetExceeded.wanted` reports the projected triangle count, saturating at `u64` max for extreme subdivision requests.
- `blood lint` still reports `silent_catch` and `unwired_export` warnings; there are no lint errors.
