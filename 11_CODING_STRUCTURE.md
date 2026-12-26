# Coding Structure

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Proposed tree

`src/features/{import,slicing,assembly,rigging,animation,retargeting,quality,export}/`; `src/engine/{math,evaluate,render-canvas2d,commands}/`; `src/domain/{schema,migrations,operations}/`; `src/storage/{indexeddb,archives,assets}/`; `src/components/{stage,timeline,inspector}/`; `src/tests/{fixtures,visual,integration}/`.

## Refactor mapping

Extract from App.tsx incrementally: toolbar, viewport, inspectors, timeline, commands. Extract from model.ts: matrices, evaluator, tracks, rig operations, renderer. Extract from SliceStudio.tsx: tools, masks, canvas, part metadata.

## Dependency rule

UI → commands → domain/evaluator → renderer/persistence adapters. Engine/domain must not import React. Storage must not import UI.

## Feature flags

`assemblyV2`, `celEditor`, `retargeting`, `cpuMesh`, `ik2Bone` default off until test gates pass.

## Non-negotiable constraints

CanvasRenderingContext2D is the primary renderer; no mandatory GPU/WebGL. All core editing, preview and export work offline; store binary assets as Blob in IndexedDB. CPU budget and memory limits must be enforced. Preserve existing slicing, FK rigging, imported sequences, onion skin, autosave, archives and PNG/spritesheet export.

## Quality gates

Compare assembled output with its source image at identical crop/scale and pose. Use alpha overlays, landmarks, silhouette IoU and difference heatmaps; numeric thresholds are configurable, not universal promises. All exports must use the same evaluator and draw path as preview.

## Migration discipline

Introduce versioned schema, pure migration functions, archive fixtures and rollback-safe backups. No destructive migration without explicit user action. Feature flags allow incremental rollout.
