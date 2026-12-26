# Character Assembly

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Rest-pose reconstruction

Place every part by source-space registration transform before rigging. Initially disable bone offsets and compare composite with original. Maintain original as ghost overlay at 50% opacity.

## Occlusion and seams

Explicit z-order per part and per pose; torso underlaps shoulders/hips, forearm underlaps sleeves, legs underlap pelvis. Feather only if needed; avoid blur and global smoothing. Mask edges and optional joint-cover sprites.

## Joint anchors

Store source-space anatomical anchors and attachment-local anchors. Recalculate local transforms from world matrices when reparenting. Allow anchor adjustment without changing visible rest pose.

## Assembly checks

Overlay/difference slider, silhouette compare, seam highlighting, disconnected island detection, mirrored side warnings and optional landmark snapping.

## Failure recovery

Every auto assembly is a preview transaction with accept/reject. Never overwrite extracted source art. Undo/redo and reset-to-source are mandatory.

## Non-negotiable constraints

CanvasRenderingContext2D is the primary renderer; no mandatory GPU/WebGL. All core editing, preview and export work offline; store binary assets as Blob in IndexedDB. CPU budget and memory limits must be enforced. Preserve existing slicing, FK rigging, imported sequences, onion skin, autosave, archives and PNG/spritesheet export.

## Quality gates

Compare assembled output with its source image at identical crop/scale and pose. Use alpha overlays, landmarks, silhouette IoU and difference heatmaps; numeric thresholds are configurable, not universal promises. All exports must use the same evaluator and draw path as preview.

## Migration discipline

Introduce versioned schema, pure migration functions, archive fixtures and rollback-safe backups. No destructive migration without explicit user action. Feature flags allow incremental rollout.
