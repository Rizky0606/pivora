# Implementation Roadmap

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Phases

P0 baseline and correctness (sessions 01–04); P1 visual reconstruction and assembly (05–08); P2 rigging and cel workflow (09–12); P3 retargeting, export and QA (13–16).

## Release gates

After P0: legacy project opens. After P1: rest pose matches source within agreed image metrics. After P2: animation/cel editor usable offline. After P3: retargeting reversible and preview/export parity.

## Prioritization

Fix correctness before adding features. If source image mismatch persists, stop advancing and diagnose registration, cropping, alpha, z-order and pivots before IK/mesh.

## Non-negotiable constraints

CanvasRenderingContext2D is the primary renderer; no mandatory GPU/WebGL. All core editing, preview and export work offline; store binary assets as Blob in IndexedDB. CPU budget and memory limits must be enforced. Preserve existing slicing, FK rigging, imported sequences, onion skin, autosave, archives and PNG/spritesheet export.

## Quality gates

Compare assembled output with its source image at identical crop/scale and pose. Use alpha overlays, landmarks, silhouette IoU and difference heatmaps; numeric thresholds are configurable, not universal promises. All exports must use the same evaluator and draw path as preview.

## Migration discipline

Introduce versioned schema, pure migration functions, archive fixtures and rollback-safe backups. No destructive migration without explicit user action. Feature flags allow incremental rollout.
