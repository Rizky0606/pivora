# Coding Agent Instructions

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Mission

Implement Pivora visual quality v2 in small reviewable sessions; do not rewrite app or silently change output semantics.

## Required workflow

Before changes inspect package.json, existing tests, src/App.tsx, src/model.ts, src/SliceStudio.tsx, persistence and export. State actual code paths. Add tests first for bugs. Run tests/typecheck/build and record results.

## No fabrication

Never claim pixel-perfect reference matching without original image and measured baseline. Never invent a repository path or API. If file is missing, record blocker and propose smallest compatible adapter.

## Definition of done

Backward compatibility, offline behavior, Canvas2D-only path, deterministic preview/export, no unsafe Blob leaks, docs and tests updated.

## Non-negotiable constraints

CanvasRenderingContext2D is the primary renderer; no mandatory GPU/WebGL. All core editing, preview and export work offline; store binary assets as Blob in IndexedDB. CPU budget and memory limits must be enforced. Preserve existing slicing, FK rigging, imported sequences, onion skin, autosave, archives and PNG/spritesheet export.

## Quality gates

Compare assembled output with its source image at identical crop/scale and pose. Use alpha overlays, landmarks, silhouette IoU and difference heatmaps; numeric thresholds are configurable, not universal promises. All exports must use the same evaluator and draw path as preview.

## Migration discipline

Introduce versioned schema, pure migration functions, archive fixtures and rollback-safe backups. No destructive migration without explicit user action. Feature flags allow incremental rollout.
