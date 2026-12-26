# Session 03 — Bone hierarchy correctness

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Objective

Preserve world pose during reparent/delete, fix shortest-angle interpolation and regression tests.

## Dependencies

Session(s): 01,02. Complete and merge dependencies before starting this session.

## Coding agent prompt

```text
You are implementing session 03: Bone hierarchy correctness for Pivora Visual Quality Overhaul v2. Read README.md, AGENTS.md, RULES.md, architecture and relevant feature specs. Inspect actual repository before touching code. Preserve Canvas2D, local-first, CPU-only core workflow and all legacy behavior. Implement only the smallest compatible change set for this session. Add unit/integration/visual tests and migration fixtures where relevant. Do not claim reference matching unless the reference image is available and measured. Report files changed, commands executed, observed results, blockers and rollback plan. Objective: Preserve world pose during reparent/delete, fix shortest-angle interpolation and regression tests.
```

## Implementation tasks

1. Inspect current code and existing tests for bone hierarchy correctness.
2. Define typed interface and minimal migration/adapter.
3. Add regression tests before changing behavior.
4. Implement and verify against golden fixtures.
5. Document any deviations and follow-up work.

## Acceptance criteria

- Demonstrable working result: Preserve world pose during reparent/delete, fix shortest-angle interpolation and regression tests.
- Existing legacy sample project opens and saves unchanged where unrelated.
- Canvas2D preview and PNG output remain consistent.
- Offline execution and CPU-only workflow tested.
- Typecheck, unit tests and build pass, or failures are explicitly documented with evidence.
- No unapproved source-art changes; rollback path exists.

## Handoff

## Evidence/Limitations

- Bone and slot interpolation tests cover the unchanged legacy `0→720°` behavior and explicit `shortest` / `continuous` segment modes; validation and archive tests cover optional-mode acceptance, invalid enum rejection, and JSON preservation. Key-helper and IK-pose tests cover shortest defaults for newly user-authored keys, while existing-key reuse and timeline copy/paste/retime retain optional modes. Generated presets and integer rigging bake keys remain legacy-compatible and are not blanket-defaulted.
- Reparent/delete baking remains integer-frame-only: `captureReparentSamples()` samples integer frames and baked local keys use integer frame positions; document validation also requires integer key frames. Exact subframe world-pose preservation is not representable with this schema/bake, so this change does not promise it and does not add fractional bake keys.
- No reference-image matching claim is made; no measured reference image was available.
- Rollback: revert the rotation-mode implementation, associated tests, and this evidence note together. No source art, fixtures, rigging bake behavior, or schema version is changed.

Provide change summary, exact test commands and outputs, screenshot/diff evidence if visual, migration notes, open issues and next-session readiness.
