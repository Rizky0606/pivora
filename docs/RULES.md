# Pivora — Mandatory Visual Quality Rules

## Artwork Rules

- Preserve original source assets.
- Never apply unintended non-uniform scaling.
- Store original crop rectangles and registration metadata.
- Do not include neighboring sprites in asset crops.
- Preserve transparent padding where required.
- Never use baked checkerboard patterns as transparency.
- Do not automatically center independently cropped animation frames.

## Rigging Rules

- Every bone must have a valid anatomical purpose.
- Every attachment must have an explicit pivot.
- Character-specific anatomy takes precedence over generic skeleton dimensions.
- Preserve bind pose and inverse bind transforms.
- Normalize mesh vertex weights.
- Prevent invalid bone hierarchy cycles.
- Use safe hierarchy modification operations.
- Do not rely on visible circular joint caps to connect limbs.

## Frame Animation Rules

- All frames in a sequence must share a defined coordinate system.
- Preserve intentional horizontal and vertical movement.
- Frame trimming must retain registration offsets.
- Frame exposures must have valid positive durations.
- Duplicate frames must be intentional.
- Onion skin must not appear in final exports.

## Preview and Export Rules

- Clean preview must exclude bones, mesh overlays, selection handles, and references.
- Preview and export must share animation evaluation logic.
- Export must preserve frame order, timing, scale, and transparency.
- Detect unsupported browser codecs.
- Release temporary image and encoding resources.

## Testing Rules

- Do not use color-presence tests as the sole proof of visual correctness.
- Maintain approved golden reference screenshots.
- Test landmark alignment and attachment transforms.
- Test setup pose, idle, walk, run, and jump.
- Test extreme but valid joint poses.
- Test mesh deformation and frame registration.
- Test project save/load and migration.
- Do not approve a visual regression merely because automated tests pass.

## Scope Rules

- Fix artwork and setup pose before adding advanced animation features.
- Do not add AI dependencies without a clear requirement.
- Do not migrate renderers without profiling evidence.
- Prioritize character fidelity over the number of available features.