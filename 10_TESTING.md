# Testing and Quality Assurance

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Test pyramid

Pure unit tests for matrices, interpolation, schema and retargeting; component interaction tests; integration tests for project roundtrip; browser visual snapshots with fixed fonts, DPR and Canvas settings.

## Golden images

Fixtures: front-facing reference, asymmetric hair, bent arms, crossed legs, overlapping limbs, transparent pixels, mirrored parts, extreme poses. Store reference PNG and expected output with tolerance and diff artifacts.

## Regression

Reparent/delete bones across clips, 179° to -179° rotation, malformed archives, image decompression bombs, switching projects during autosave, cache eviction, offline editing.

## Performance gates

Define reproducible target hardware and scenes before setting thresholds. Benchmark drag FPS, render ms/frame, peak RAM and export throughput on CPU-only laptop; fail on significant regression relative to baseline.

## Acceptance workflow

Run typecheck, unit tests, build, browser smoke, visual diffs, legacy archive roundtrip and offline smoke before merge.

## Non-negotiable constraints

CanvasRenderingContext2D is the primary renderer; no mandatory GPU/WebGL. All core editing, preview and export work offline; store binary assets as Blob in IndexedDB. CPU budget and memory limits must be enforced. Preserve existing slicing, FK rigging, imported sequences, onion skin, autosave, archives and PNG/spritesheet export.

## Quality gates

Compare assembled output with its source image at identical crop/scale and pose. Use alpha overlays, landmarks, silhouette IoU and difference heatmaps; numeric thresholds are configurable, not universal promises. All exports must use the same evaluator and draw path as preview.

## Migration discipline

Introduce versioned schema, pure migration functions, archive fixtures and rollback-safe backups. No destructive migration without explicit user action. Feature flags allow incremental rollout.
