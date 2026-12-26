# Project Rules

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Hard rules

No forced cloud uploads; no GPU requirement; no loss of original art; no destructive auto-assembly; no uncontrolled dependency additions; no bypass of validation; no replacing whole app.

## Engineering rules

Strict TS, finite matrices, immutable domain commands, transactional undo/redo, explicit migrations, abortable long operations, decoded-pixel limits, deterministic frame evaluation.

## Visual rules

Preserve source identity and proportions; source-coordinate registration; explicit z-order and anchors; avoid independent scaling or recentering of extracted parts; compare against reference.

## Delivery rules

Each session ships code, tests, documented commands/results, rollback notes and dependency updates; never mark untested behavior as verified.

## Non-negotiable constraints

CanvasRenderingContext2D is the primary renderer; no mandatory GPU/WebGL. All core editing, preview and export work offline; store binary assets as Blob in IndexedDB. CPU budget and memory limits must be enforced. Preserve existing slicing, FK rigging, imported sequences, onion skin, autosave, archives and PNG/spritesheet export.

## Quality gates

Compare assembled output with its source image at identical crop/scale and pose. Use alpha overlays, landmarks, silhouette IoU and difference heatmaps; numeric thresholds are configurable, not universal promises. All exports must use the same evaluator and draw path as preview.

## Migration discipline

Introduce versioned schema, pure migration functions, archive fixtures and rollback-safe backups. No destructive migration without explicit user action. Feature flags allow incremental rollout.
