# UI/UX and Editor Flow

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Layout

Top toolbar for import/save/export, left asset/part tree, center Canvas2D stage, right inspector, bottom timeline. Responsive panels and keyboard shortcuts.

## Visual fidelity tools

Reference overlay opacity slider, side-by-side view, difference heatmap, seam markers, pivot guides, snap controls, silhouette toggle, before/after snapshot.

## Modes

Import → Slice → Assemble → Rig → Animate (Bone/Cel/Hybrid) → Retarget → Export. Switching modes preserves document and undo history.

## Interaction

Pan via space-drag; wheel zoom around cursor; fit, 100%, pixel grid, drag handles, bone segment hit testing, alpha-aware sprite picking.

## Accessibility

Readable focus rings, keyboard operability, non-color-only QA warnings, confirmation for destructive actions, autosave status and errors.

## Non-negotiable constraints

CanvasRenderingContext2D is the primary renderer; no mandatory GPU/WebGL. All core editing, preview and export work offline; store binary assets as Blob in IndexedDB. CPU budget and memory limits must be enforced. Preserve existing slicing, FK rigging, imported sequences, onion skin, autosave, archives and PNG/spritesheet export.

## Quality gates

Compare assembled output with its source image at identical crop/scale and pose. Use alpha overlays, landmarks, silhouette IoU and difference heatmaps; numeric thresholds are configurable, not universal promises. All exports must use the same evaluator and draw path as preview.

## Migration discipline

Introduce versioned schema, pure migration functions, archive fixtures and rollback-safe backups. No destructive migration without explicit user action. Feature flags allow incremental rollout.
