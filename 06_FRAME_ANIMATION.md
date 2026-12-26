# Frame-by-Frame Animation

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Cel model

Each frame cel is editable raster layer (Blob-backed) with exposure duration, layer ID, registration anchor and revision. Support blank, duplicate, hold, clear, paint, erase, undo and onion skin.

## Workflow

Create a key pose, duplicate it, adjust anatomy and silhouette while keeping character design stable. Different frames should show meaningfully distinct poses, not near-identical images.

## Registration

Every frame uses fixed document coordinates and character anchor; never independently auto-center by nontransparent bounding box. Offer alignment guides and ghosted previous/next frame.

## Hybrid evaluation

Bone tracks, slot transform tracks and cel exposure tracks evaluated at integer frame; cels may attach to bones or overlay scene. Explicit blend and priority order.

## Timing

FPS 12/24/30 configurable, frame integer keys, duration positive, hold exposure, scrubbing, multi-select retime, onion skin opacity and frame export.

## Non-negotiable constraints

CanvasRenderingContext2D is the primary renderer; no mandatory GPU/WebGL. All core editing, preview and export work offline; store binary assets as Blob in IndexedDB. CPU budget and memory limits must be enforced. Preserve existing slicing, FK rigging, imported sequences, onion skin, autosave, archives and PNG/spritesheet export.

## Quality gates

Compare assembled output with its source image at identical crop/scale and pose. Use alpha overlays, landmarks, silhouette IoU and difference heatmaps; numeric thresholds are configurable, not universal promises. All exports must use the same evaluator and draw path as preview.

## Migration discipline

Introduce versioned schema, pure migration functions, archive fixtures and rollback-safe backups. No destructive migration without explicit user action. Feature flags allow incremental rollout.
