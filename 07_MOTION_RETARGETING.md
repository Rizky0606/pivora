# Motion Retargeting

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Motion representation

Reusable semantic skeleton clips in normalized coordinates; joint mapping by roles, not array indices. Store rest orientations, limb lengths, root translation, bend direction and timing.

## Retarget algorithm

1 validate mappings; 2 normalize source rest pose; 3 compute local rotations; 4 scale root movement by height ratio; 5 map rotations into target rest axes; 6 optional foot/hand IK corrections; 7 bake preview clip.

## Safety

Clamp unrealistic joint ranges; preserve target art, local anchors and z-order. Missing joints gracefully skip with warnings; do not infer anatomy silently.

## Editor UX

Source/target side-by-side, joint mapping panel, contact markers, motion strength, root-motion scale, preview before apply, reversible bake.

## Tests

Same-rig identity, mismatched limb lengths, left/right swapped detection, missing bones, root motion and foot locking.

## Non-negotiable constraints

CanvasRenderingContext2D is the primary renderer; no mandatory GPU/WebGL. All core editing, preview and export work offline; store binary assets as Blob in IndexedDB. CPU budget and memory limits must be enforced. Preserve existing slicing, FK rigging, imported sequences, onion skin, autosave, archives and PNG/spritesheet export.

## Quality gates

Compare assembled output with its source image at identical crop/scale and pose. Use alpha overlays, landmarks, silhouette IoU and difference heatmaps; numeric thresholds are configurable, not universal promises. All exports must use the same evaluator and draw path as preview.

## Migration discipline

Introduce versioned schema, pure migration functions, archive fixtures and rollback-safe backups. No destructive migration without explicit user action. Feature flags allow incremental rollout.
