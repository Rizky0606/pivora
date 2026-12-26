# Product Requirements Document

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Problem

Current sliced-part results can diverge visually from reference artwork: seams, scale drift, incorrect overlaps, pivot placement and motion distortion. Goal: preserve character identity while enabling smooth reusable animation.

## Personas and jobs

Solo animator imports a single character image, creates clean parts, assembles a rig, animates bones or paints cels, retargets reusable actions, previews and exports locally.

## In-scope

Reference-aware segmentation assistance (manual-first), source-preserving part extraction, semantic labels, assembly validation, FK/optional IK, cel drawing, motion retargeting, visual QA, deterministic export.

## Out-of-scope

Mandatory cloud AI, remote file storage, GPU-only shaders, automatic perfect anatomy recognition, photorealistic 3D, breaking changes to existing projects.

## Acceptance

Import legacy archive; visually reconstruct reference in rest pose; edit and undo without drift; scrub timeline; export PNG identical to preview at same frame and resolution; operate with network disabled.

## Non-negotiable constraints

CanvasRenderingContext2D is the primary renderer; no mandatory GPU/WebGL. All core editing, preview and export work offline; store binary assets as Blob in IndexedDB. CPU budget and memory limits must be enforced. Preserve existing slicing, FK rigging, imported sequences, onion skin, autosave, archives and PNG/spritesheet export.

## Quality gates

Compare assembled output with its source image at identical crop/scale and pose. Use alpha overlays, landmarks, silhouette IoU and difference heatmaps; numeric thresholds are configurable, not universal promises. All exports must use the same evaluator and draw path as preview.

## Migration discipline

Introduce versioned schema, pure migration functions, archive fixtures and rollback-safe backups. No destructive migration without explicit user action. Feature flags allow incremental rollout.
