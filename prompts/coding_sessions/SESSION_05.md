# Session 05 — Canvas2D rendering boundary

> Pivora Visual Quality Overhaul v2 | Status: implementation specification | 2026-12-25

**Source basis:** prior static review of `pivora-main.zip`, prior 2D Animation Rigging Studio specification, and user-described reference-image issues. The original `pivora-main (1).zip` and image pixels were not accessible in this session. All file paths and integration points must be revalidated against the actual repository before edits.

## Objective

Extract evaluator/render adapter without changing output; pixel comparison tests.

## Dependencies

Session(s): 01,03. Complete and merge dependencies before starting this session.

## Coding agent prompt

```text
You are implementing session 05: Canvas2D rendering boundary for Pivora Visual Quality Overhaul v2. Read README.md, AGENTS.md, RULES.md, architecture and relevant feature specs. Inspect actual repository before touching code. Preserve Canvas2D, local-first, CPU-only core workflow and all legacy behavior. Implement only the smallest compatible change set for this session. Add unit/integration/visual tests and migration fixtures where relevant. Do not claim reference matching unless the reference image is available and measured. Report files changed, commands executed, observed results, blockers and rollback plan. Objective: Extract evaluator/render adapter without changing output; pixel comparison tests.
```

## Implementation tasks

1. Inspect current code and existing tests for canvas2d rendering boundary.
2. Define typed interface and minimal migration/adapter.
3. Add regression tests before changing behavior.
4. Implement and verify against golden fixtures.
5. Document any deviations and follow-up work.

## Acceptance criteria

- Demonstrable working result: Extract evaluator/render adapter without changing output; pixel comparison tests.
- Existing legacy sample project opens and saves unchanged where unrelated.
- Canvas2D preview and PNG output remain consistent.
- Offline execution and CPU-only workflow tested.
- Typecheck, unit tests and build pass, or failures are explicitly documented with evidence.
- No unapproved source-art changes; rollback path exists.

## Handoff

Provide change summary, exact test commands and outputs, screenshot/diff evidence if visual, migration notes, open issues and next-session readiness.
