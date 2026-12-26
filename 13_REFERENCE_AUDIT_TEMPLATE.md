# Reference Image Audit Template

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Inputs required

Original reference PNG, part sheet PNGs, current Pivora preview screenshots, desired assembled rest pose, example animation frames. Record dimensions and file hashes.

## Checklist

Check face/hair proportions, eyes, limbs, hands, feet, color palette, alpha halos, seam visibility, layer order, silhouette, pivots and pose alignment. Annotate coordinates on each reference.

## Evidence

Capture source and output at same resolution and frame. Include image overlay, difference heatmap, issue severity, reproducible steps and affected part IDs.

## Known limitation

Original image pixels were not available for inspection here. Do not treat generic anatomical values or visual similarity claims as measurements from those images.

## Non-negotiable constraints

CanvasRenderingContext2D is the primary renderer; no mandatory GPU/WebGL. All core editing, preview and export work offline; store binary assets as Blob in IndexedDB. CPU budget and memory limits must be enforced. Preserve existing slicing, FK rigging, imported sequences, onion skin, autosave, archives and PNG/spritesheet export.

## Quality gates

Compare assembled output with its source image at identical crop/scale and pose. Use alpha overlays, landmarks, silhouette IoU and difference heatmaps; numeric thresholds are configurable, not universal promises. All exports must use the same evaluator and draw path as preview.

## Migration discipline

Introduce versioned schema, pure migration functions, archive fixtures and rollback-safe backups. No destructive migration without explicit user action. Feature flags allow incremental rollout.
