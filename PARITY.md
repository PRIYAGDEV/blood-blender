# Blender parity audit

Baseline: branch `vibe/feature-wave-205de8`, HEAD `b2f8c82086a21155a392c376c101f1976ed8f537`, Blood 0.0.28. `blood check` passes and `blood test` reports 556/556 passing before new work.

This is a capability audit, not a claim of complete Blender parity. “Partial” means the repository has a deterministic subset but not the requested behavior. Every new milestone must preserve headless operation, deterministic bytes, schema-v10 backward compatibility, atomic JSON errors, CLI/JSON-RPC/MCP access, tests, and a proof artifact.

| Requested area | Current state | Remaining work |
|---|---|---|
| Sculpting brushes | Implemented subset: draw, inflate, smooth, flatten, pinch and crease with radius/strength and smoothstep/linear/constant falloff (milestone 29) | Dynamic topology, multiresolution displacement and paint masks remain outside the current kernel |
| Proportional editing and snapping | Implemented subset: mesh-local weighted TRS deltas, modelling-op post-processing, and deterministic vertex/edge/face/grid snapping (milestone 30) | Add selection masks and world-space/parent-relative target transforms |
| Object constraints | Implemented subset: deterministic copy/copy-location/copy-rotation/copy-scale, z/-z track-to and limit-distance with offsets, influence, fixed-pass chains, cycle/reference validation and render-time evaluation (milestone 31) | Add per-channel constraint stacks, more track axes/space controls and export-time evaluated transforms |
| Collections and outliner | Implemented subset: 64 nested versioned collections, canonical single-assignment membership moves, reparenting, inherited runtime hide/show, child-protected delete and schema-v10 extension persistence (milestone 32) | Add multi-collection linking, outliner selection/editing, object-delete membership cleanup and export visibility policy |
| Shader node graph | Implemented subset: rgb/value/texcoord/procedural texture/noise/fresnel/mix/math/principled; linked base color and metallic/roughness/emission/alpha/transmission bake to deterministic runtime maps, with scalar IOR/thickness and direct view-dependent Schlick Fresnel (milestone 33) | Add image-texture nodes inside arbitrary graphs, broader Fresnel/mix placement, spectral inputs and full Blender node parity |
| Compositor nodes | Partial: render layers and ordered over/add compositing | Add deterministic blur, glare/bloom, colour balance and alpha-over node operations after render |
| Geometry nodes lite | Partial: fixed mesh sources and transform/array/join/subdivision/solidify/bevel/decimate ops | Add point/face distribution, instancing and realize-instances operations |
| Cloth and rigid body | Partial: fixed-step Verlet cloth with vertex pins and ground clamp; point rigid bodies with ground response | Add pin groups and primitive collision; assess rigid-body collision gaps after cloth |
| Hair/fur | Partial: seeded face-rooted capped tube meshes with length/radius/bend | Add grooming controls and curve-strand representation/rendering while preserving old scenes |
| Volumetrics | Partial: normalized screen-space fog only | Add homogeneous volume density/absorption to deterministic path tracing |
| Animation | Partial: transform/material keyframes, easing and loop modes | Add NLA-style strips, bezier/constant interpolation and property drivers |
| Grease pencil lite | Partial: normalized 2D stroke animation and PNG/AVI output | Add 3D-space stroke objects and deterministic 3D stroke rendering |
| Video sequencer lite | Implemented subset: scene/color/PNG clips, cuts, opacity, fades, frame PNGs, raw AVI and manifest | No new milestone unless the fresh audit finds a concrete missing requested behavior |

## Remaining gap order

1. ~~Complete sculpt brushes and falloff~~ — completed in milestone 29.
2. ~~Proportional editing and snapping~~ — completed in milestone 30; world-space/parent-relative snapping and selection masks remain open.
3. ~~Object constraints~~ — completed requested subset in milestone 31; constraint stacks and additional spaces/axes remain open.
4. ~~Collections and outliner operations~~ — completed requested nested subset in milestone 32; multi-linking and deeper outliner editing remain open.
5. ~~Complete the requested shader-node subset~~ — completed procedural texture, linked-channel and direct-Fresnel subset in milestone 33; arbitrary image/Fresnel graphs remain open.
6. Compositor nodes.
7. Geometry-node instancing and point distribution.
8. Cloth collision/pin groups and any remaining rigid-body gap.
9. Hair grooming and curve strands.
10. Homogeneous path-traced volumes.
11. NLA, interpolation and drivers.
12. 3D grease-pencil strokes.
13. Re-audit the sequencer and then select the next highest-value Blender parity gaps.

## Cross-cutting parity limits

The kernel is CPU-only and headless. Existing limitations remain explicit in README.md: screen-space fog is not participating media, tube hair is not groomed curves, geometry/shader graphs are fixed subsets, sculpting edits existing vertices, retopology is voxel-based, render layers are raster-oriented, collaboration is local-file optimistic concurrency, and plugins are declarative RPC aliases. These are not silently represented as full Blender implementations.
