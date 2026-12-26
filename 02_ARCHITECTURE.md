# Architecture

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Pipeline

Source image → asset metadata → segmentation/part extraction → registration/anchors → assembly graph → rig binding → evaluator → Canvas2D renderer → QA/export. Cel editor produces raster layers consumed by same evaluator.

## Boundaries

UI components dispatch typed commands. Domain model is pure and immutable. Evaluator calculates matrices, visibility and resolved attachment frames. Renderer consumes a RenderScene; persistence handles blobs and project migrations. QA reads rendered pixels without mutating source.

## Rendering

Retain drawScene() behavior through adapter, deterministic transform stack save/restore, DPR-independent document-space math, offscreen canvas for previews, and explicit blend modes. Mesh triangles only as optional CPU Canvas2D path after benchmarks.

## Performance

No full JSON clone per pointer move. Transient drag state, command commit on pointer-up, requestAnimationFrame coalescing, decoded-image LRU, max image pixel count, bounded export batches.

## Risk and fallback

Complex mesh and IK remain optional behind flags; disable them without affecting sprite rigging. Preview and export use shared evaluator.

## Non-negotiable constraints

CanvasRenderingContext2D is the primary renderer; no mandatory GPU/WebGL. All core editing, preview and export work offline; store binary assets as Blob in IndexedDB. CPU budget and memory limits must be enforced. Preserve existing slicing, FK rigging, imported sequences, onion skin, autosave, archives and PNG/spritesheet export.

## Quality gates

Compare assembled output with its source image at identical crop/scale and pose. Use alpha overlays, landmarks, silhouette IoU and difference heatmaps; numeric thresholds are configurable, not universal promises. All exports must use the same evaluator and draw path as preview.

## Migration discipline

Introduce versioned schema, pure migration functions, archive fixtures and rollback-safe backups. No destructive migration without explicit user action. Feature flags allow incremental rollout.
