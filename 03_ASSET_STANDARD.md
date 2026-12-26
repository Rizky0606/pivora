# Asset Standard

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Canonical asset

Retain immutable original image and source bounds. Every part stores sourceAssetId, cropRect, source-space polygon/mask, local origin, registration matrix, pixels-per-unit, role, layer order and alpha trim offsets.

## Image extraction

Use premultiplied-alpha-safe compositing; do not regenerate anatomy during cutting. Polygon masks with feather 0 by default; add non-destructive overlap padding and hidden-underlap patches. Never crop away anchor context without recording offset.

## Names and roles

head, torso, pelvis, upperArm.L/R, lowerArm.L/R, hand.L/R, thigh.L/R, shin.L/R, foot.L/R; optional hair, eyes, mouth, accessories. Stable IDs independent of display names.

## Consistency rules

Single source of truth for canvas size, pixel density, colors and character proportions. Each extracted part is registered in original source coordinates; avoid independent per-part rescaling.

## QA

Alpha edge halo check, empty masks, duplicated pixels, missing limbs, transparent holes, color seam mismatch, landmark error and visible bounding box mismatch.

## Non-negotiable constraints

CanvasRenderingContext2D is the primary renderer; no mandatory GPU/WebGL. All core editing, preview and export work offline; store binary assets as Blob in IndexedDB. CPU budget and memory limits must be enforced. Preserve existing slicing, FK rigging, imported sequences, onion skin, autosave, archives and PNG/spritesheet export.

## Quality gates

Compare assembled output with its source image at identical crop/scale and pose. Use alpha overlays, landmarks, silhouette IoU and difference heatmaps; numeric thresholds are configurable, not universal promises. All exports must use the same evaluator and draw path as preview.

## Migration discipline

Introduce versioned schema, pure migration functions, archive fixtures and rollback-safe backups. No destructive migration without explicit user action. Feature flags allow incremental rollout.
