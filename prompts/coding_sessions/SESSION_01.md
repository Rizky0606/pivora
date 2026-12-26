# Session 01 — Repository audit and evaluator diagnostic

> Pivora Visual Quality Overhaul v2 | Status: repository audit and evaluator diagnostic recorded; visual golden/reference pixels unavailable | 2026-12-25

## Verified repository entry points

- `src/StageEditor.tsx` renders the preview stage and calls `drawScene` with the current frame, image map, evaluated items, and camera pose. Stage canvas backing scale is capped by `stageBackingScale`; the stage UI can draw bones, selection, mesh guides, onion skin, and cel previews on top of artwork.
- `src/canvasRenderer.ts` owns Canvas2D scene drawing. `renderFrameCanvas()` calls the same `drawScene()` evaluator/render path for export. `src/useExportManager.tsx` invokes it for PNG sequence and spritesheet frames; `src/motionEncoder.ts` also draws through `drawScene()` for motion output.
- `src/projectValidation.ts` validates schema v1 and migrates missing/v0 schema markers to v1 without changing unrelated project fields. `src/projectArchive.ts` and `src/api.ts` connect archive import/export and local IndexedDB blob persistence.
- Regression coverage lives in Vitest tests beside modules and Playwright tests in `e2e/`; `src/model.bench.ts` is the existing evaluator benchmark.

## Preview/export parity boundary

Preview and PNG export share `drawScene()`, but parity is conditional: stage preview camera can be disabled (`Preview dari kamera`), while export always uses the active clip camera. The browser smoke check in `e2e/scene-workflow.e2e.ts` enables preview camera and compares one representative opaque artwork pixel at matching document coordinates with the corresponding pixel in a decoded frame-0 PNG. It deliberately excludes editor overlays and checkerboard presentation. This is a narrow smoke check under matched camera settings, not an identical-frame or full-canvas parity claim; it does not cover unlike camera settings, overlays, device-pixel scaling, or a reference image.

## Legacy artifact

`src/fixtures/legacy-project-v0.json` is an immutable sanitized schema-v0 document with a two-bone rig, sprite attachment, animated bone track, and sequence exposure. `src/projectValidation.test.ts` migrates it through the existing pure migration function and explicitly asserts fixture-backed asset fields, bone hierarchy/transforms, slot attachment, sequence frames, clip properties, and track keyframes. This records observed migration behavior without introducing new migration rules.

## Evaluator benchmark diagnostic (outside supported Node engines)

Ran `npm run bench:model` on Node v26.13.0, win32/x64; this runtime is outside the package's declared engines (`>=22 <23 || >=24 <25`) and these numbers are diagnostic only, not a supported-runtime performance baseline. Existing fixtures reported: sample = 12 bones, 14 slots, 27 active keys, one sequence, two swaps, 48 frames; scaled = 96 bones, 112 slots, 216 active keys, eight sequences, 16 swaps, 48 frames. Observed `evaluate()` results: sample 124,751.95 ops/s (mean 0.0086 ms); scaled 15,994.81 ops/s (mean 0.0653 ms). This is an evaluator-only Node benchmark, not browser render/export throughput or a hardware-independent performance promise. Renderer/export throughput remains unmeasured.

## Reference and visual-baseline limits

No approved reference pixels are present in the repository. Session 01 records the repository audit and evaluator diagnostic only; visual golden/reference-pixel artifacts and reference-match scores are unavailable, and no reference matching is claimed. The representative-pixel smoke check uses generated synthetic artwork.

## Checks

- `npm run bench:model` — passed earlier; Node v26.13.0 is outside the declared engine range, so results are diagnostic only.
- After the final E2E formatting edit, ran in this exact order: `npm run typecheck` — passed (`tsc --noEmit`, exit 0); `npm test -- src/projectValidation.test.ts -t "immutable v0 fixture"` — passed (1 passed, 65 skipped; 66 total); `npm run test:e2e -- e2e/scene-workflow.e2e.ts` — passed (4 passed, 1 skipped; 5 total; 10.0s).

## Rollback

Revert the added legacy fixture, its migration assertion/import, the focused Playwright parity test/helper, and this baseline record. No serialized user projects, app behavior, migration logic, reference art, or dependencies are changed.
