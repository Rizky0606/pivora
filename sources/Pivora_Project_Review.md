# Pivora — Project Review & Improvement Plan

**Reviewed package:** `pivora-main.zip`  
**Review date:** 24 December 2026  
**Review type:** Static source-code and architecture review  
**Scope:** React UI, rigging model, animation evaluator, slicing, persistence, archive handling, timeline, export, tests, and project documentation.

## 1. Executive Summary

Pivora is a real working foundation, not merely a UI mockup. It already implements image slicing, sprite-based bone rigging, FK keyframe animation, imported frame sequences, onion skin, local IndexedDB storage, portable project archives, and PNG/spritesheet export.

It is not yet equivalent to the agreed 2D Animation Rigging Studio specification. The current hybrid mode means **bone-rigged sprites plus imported image sequences**. It does not yet include mesh deformation or a true in-editor frame drawing/cel workflow. GIF and WebM export are also absent.

**Recommendation:** do not rewrite the project. Keep the existing import/slicing, sprite rigging, local storage, archive, and PNG export foundations. First harden transform correctness and document validation, then refactor the large modules, add a genuine frame drawing system and richer animation tracks, and only after that add mesh/IK and the remaining export formats.

## 2. What Is Already Good

1. **Useful end-to-end foundation.** `App.tsx`, `SliceStudio.tsx`, and `model.ts` contain working implementations for image import, manual slicing, rig generation, posing, timeline playback, and export.
2. **Practical slicing workflow.** `SliceStudio.tsx` supports rectangular and polygon selection, transparent clipping, role assignment, source registration metadata, patch painting, erase, restore, and color sampling. The source image is retained rather than overwritten.
3. **Sprite rig model is understandable.** `src/model.ts` uses a `Bone → Slot → Attachment` model. A slot can reference a sprite or an image sequence and can be attached to a bone.
4. **Rest pose and animation pose are separated.** Bone rest values are stored independently from clip keyframes.
5. **Preview and PNG export share the evaluator/render path.** `evaluate()` and `drawScene()` are shared, reducing the risk of different frame logic between preview and PNG export.
6. **Local-first storage is thoughtfully implemented.** Project documents and image Blobs are stored in IndexedDB. Images are not embedded as base64 in saved project JSON.
7. **Portable project archive has meaningful safeguards.** `projectArchive.ts` checks ZIP structure, paths, CRC, entry counts, MIME types, and archive size limits. Archive tests cover several malformed cases.
8. **Autosave and project switching received attention.** `projectSwitch.ts` has tests for in-flight saves and overlapping project switches.
9. **Export size limits exist.** `exportLimits.ts` prevents obviously excessive render and archive allocations.
10. **Strict TypeScript and CI are configured.** `tsconfig.json` enables strict checks; GitHub Actions is configured for Node 22 and 24.
11. **README is candid about limitations.** It explicitly states that mesh, IK, GIF/WebM, audio, camera, and AI segmentation are not implemented.

## 3. Main Gaps Against the Agreed Specification

| Area | Current state | Required improvement |
|---|---|---|
| Cut-out rigging | Implemented for sprite attachments | Harden reparent/delete operations and improve viewport editing |
| Mesh rigging | No mesh model or renderer | Add mesh topology, weights, skinning, and deformation |
| IK | No IK constraints or solver | Start with a stable two-bone arm/leg solver |
| Frame-by-frame | Imports image sequences and edits exposure | Add a real cel/drawing editor inside the animation workflow |
| Hybrid timeline | Bone tracks plus sequence exposure tracks | Add explicit cel, slot-transform, and later mesh tracks |
| Drawing | Brush/eraser/restore for sliced-part repair | Add per-frame brush, eraser, color, clear, duplicate, and onion skin |
| Export | PNG sequence and spritesheet | Add GIF and WebM through deterministic frame encoding |
| Viewport | Automatically fit to available panel | Add zoom, pan, fit, pixel zoom, and better transform gizmos |
| Project validation | Mostly shallow structural checks | Deep schema validation and migrations |
| Architecture | Several very large files | Split by feature and engine responsibility |

## 4. High-Priority Correctness Problems

### 4.1 Reparenting a bone can move the character unexpectedly

**Evidence:** `src/App.tsx`, `BoneInspector`, parent selector around lines 4068–4090. The handler changes `parentId` only. It does not recalculate `restX`, `restY`, `restRotation`, or clip keyframes to preserve the bone's world transform.

**Impact:** selecting a different parent can make the bone, all attached parts, and its descendants jump to a different location or rotation.

**Fix:** implement a `reparentBone({ boneId, newParentId, preserveWorld: true })` domain operation. Capture the old world transform, calculate the new local transform relative to the new parent, and preserve the rest pose. For animated clips, bake the affected bone's world transform against the new parent at the relevant frames (or all integer frames within a defined safe clip limit) so parent animation does not change the child's visible motion. Add regression tests for root-to-child, child-to-root, and moving between branches.

### 4.2 Deleting a bone can break descendants and animation

**Evidence:** `src/App.tsx`, `deleteBone()` around lines 1535–1563. Child bones have their `parentId` changed to the deleted bone's parent without recalculating local transforms. Attached slots are detached using the current frame's world pose, even though the removed bone may have different poses in other frames or clips.

**Impact:** deleting a middle bone can shift children. Detaching a sprite at one current frame can also freeze or alter its movement across other frames.

**Fix:** do not silently reparent/detach. Offer explicit operations:
- Delete bone and preserve child world pose/motion (bake transforms).
- Delete subtree (with a clear preview of affected layers).
- Cancel.

When attachments are affected, preserve their motion by transferring them to a replacement/parent track or by baking a suitable slot-transform track. Keep undo as a safety net, not as the only protection.

### 4.3 Rotation interpolation does not use shortest-angle interpolation

**Evidence:** `src/model.ts`, `interpolatePose()` and `interpolateValue()` around lines 256–328. Rotation is interpolated through the same scalar interpolation path as X and Y.

**Impact:** a rotation from 170° to -170° can travel through 0° (a 340° turn) instead of taking the short 20° path. The reverse case can also produce unexpected motion.

**Fix:** add angle-aware interpolation using a normalized angular delta. Keep an explicit option for intentional full turns so users can choose shortest path or continuous spin. Add tests around 179°/-179°, 350°/10°, and multi-turn animation.

### 4.4 Project validation is too shallow

**Evidence:** `src/api.ts`, `assertValidDoc()` around lines 263–279 checks JSON parsing and that `assets`, `bones`, `slots`, and `clips` are arrays. `src/projectArchive.ts`, `parseDoc()` around lines 59–75 also performs limited structural validation and checks asset rows, but does not deeply validate all bone, slot, attachment, clip, keyframe, or reference fields.

**Impact:** a malformed or older project archive can pass initial validation and later fail in rendering or editor components. Missing IDs, invalid transforms, bad parent references, duplicate keys, or missing assets could cause inconsistent behavior.

**Fix:** define versioned runtime schemas (for example with Zod) for every entity. Validate:
- unique IDs;
- numeric values are finite and within sensible ranges;
- parent IDs exist and hierarchy is acyclic;
- slot bone references exist;
- all attachment and sequence asset IDs exist;
- keyframes are valid, unique per track/frame, and within valid bounds;
- frame exposure durations are positive integers;
- clip active ID exists;
- document dimensions and FPS are valid.

Add explicit migration functions from each old `schemaVersion` to the latest schema. Validate on open and archive import, not only when saving.

## 5. Animation Workflow Weaknesses

### 5.1 Imported frame sequences are not a true drawing editor

**Evidence:** `Attachment` in `src/model.ts` supports `sprite` or `sequence`; `SequenceEditor` in `src/App.tsx` controls imported frame assets and exposure. The drawing canvas in `SliceStudio.tsx` is for repairing sliced image parts, not painting a new cel at a timeline frame.

**Impact:** the requested basic frame-by-frame drawing workflow is missing. Users must draw in another program and import every frame.

**Fix:** introduce a dedicated `Drawing/Cel Editor` in Animation workspace:
- create blank cel at current frame;
- brush, eraser, color picker, brush size and opacity;
- clear/duplicate/delete cel;
- import image into a cel;
- onion skin previous and next cels;
- cel exposure duration and hold;
- a dedicated cel track on the timeline;
- save each cel as an asset Blob and reference it from a frame/cel record.

The existing import-sequence functionality can remain as a fast way to populate a cel track.

### 5.2 The current “hybrid” implementation is partial

**Evidence:** a slot attachment can be a sprite or image sequence, and clips have bone tracks plus sequence overrides/attachment swaps. There are no mesh structures, vertex weights, mesh tracks, or deformation evaluator in `src/model.ts`.

**Impact:** it cannot yet bend a bitmap part naturally or combine bone, deformable mesh, and hand-drawn cels as originally intended.

**Fix:** define a discriminated track model before adding more animation features:

```ts
type AnimationTrack =
  | BoneTransformTrack
  | SlotTransformTrack
  | MeshDeformTrack
  | CelTrack;
```

Each track should have a stable target ID and type-specific payload. The evaluator should resolve all tracks into one immutable evaluated scene/pose.

### 5.3 Only bone position and rotation are animated

**Evidence:** `Keyframe` in `src/model.ts` contains `x`, `y`, `rotation`, and interpolation. `Slot` has `scaleX`, `scaleY`, and `opacity`, but those values are static properties rather than animated channels.

**Impact:** users cannot animate squash/stretch, fading, independent prop movement, or a layer's scale without creating extra bones or swapping images.

**Fix:** introduce typed property channels for bone and slot transforms. At minimum support position, rotation, scale X/Y, and opacity. Add step interpolation for discrete visibility/attachment changes. Keep attachment swaps as discrete events, not numeric interpolation.

### 5.4 Keyframes are selectable but timeline editing is limited

**Evidence:** keyframe markers in `src/App.tsx` around lines 2952–2986 are clickable to select a keyframe. The marker has no drag-to-retime behavior.

**Impact:** retiming requires moving the playhead and editing/adding keys rather than directly manipulating the timeline. There is no obvious multi-key selection or copy/paste workflow.

**Fix:** add drag-to-move keyframes, multi-select, copy/paste, delete, and optional snapping. Add timeline zoom and horizontal navigation. Keep the inspector for precise numeric editing.

### 5.5 Frame registration can drift

**Evidence:** a sequence is a list of assets with durations. The slot has one normalized pivot and one scale; there is no per-frame registration point or per-frame offset.

**Impact:** if imported images have different dimensions or their character is not placed at the same coordinates, the animated part can jump between exposures.

**Fix:** either normalize every imported sequence to one common canvas or store per-frame anchor/pivot/offset metadata. Provide a registration overlay and an option to align frames to a common anchor.

## 6. Rigging and Viewport Improvements

### 6.1 Main stage needs navigation tools

**Evidence:** the main stage computes a fit scale from the available panel. The main editor tool set is move, rotate, and pivot. Zoom and pan are available in `SliceStudio`, but not in the main rigging stage.

**Impact:** precise pivot placement and editing on small joints or large canvases is difficult.

**Fix:** add zoom around cursor, pan (space + drag or middle mouse), fit canvas, 100%/pixel view, and optional grid/guides. Keep coordinate conversion in one tested viewport controller.

### 6.2 Hit testing uses image rectangles

**Evidence:** `onCanvasPointerDown()` in `src/App.tsx` selects slots by testing whether the pointer is inside the asset's rectangular bounds after transform. It does not test alpha transparency.

**Impact:** transparent padding around an image can intercept clicks and make it difficult to select a lower part behind it.

**Fix:** add cached alpha-mask hit testing at a sensible resolution, or provide a modifier/selection mode to click through transparent pixels. Always keep reliable selection through the layer list.

### 6.3 Bone selection is joint-centric

**Evidence:** the stage hit test searches for the nearest bone origin/joint. Bone overlays are drawn as lines, but the selection hit test does not measure distance to the bone segment.

**Impact:** selecting a long bone by clicking its segment can be harder than expected.

**Fix:** use point-to-segment distance for bone hit testing, then display clear joint and endpoint handles.

### 6.4 Auto-rigging is role/template based, not automatic body recognition

**Evidence:** the slicing workflow asks users to assign predefined front/side body roles; `buildRigFromParts()` maps those roles to a standard skeleton.

**Impact:** this is useful, but it does not detect body parts from an arbitrary image. It depends on careful user slicing and role assignment.

**Fix:** keep the current deterministic role-based rig builder. Improve it with part-role validation, duplicate-role warnings, joint preview, and a before/after rig preview. Treat AI segmentation as optional future assistance, not as a prerequisite for a reliable editor.

## 7. Rendering, Performance, and Memory

### 7.1 Canvas 2D is currently used, not PixiJS

**Evidence:** the stage and `drawScene()` use the Canvas 2D API. `package.json` does not include PixiJS.

**Assessment:** this is not automatically a mistake. Canvas 2D is a reasonable lightweight choice for the current sprite/FK workflow and keeps export straightforward. It becomes a limitation when large scenes and deformable meshes are introduced.

**Fix:** do not rewrite the renderer immediately. First introduce a renderer boundary and keep domain/evaluation code independent. Continue with Canvas 2D for sprites/cels. When mesh deformation is implemented, benchmark a triangle renderer against a WebGL/PixiJS renderer. Choose based on measurable performance and export consistency.

### 7.2 Full document cloning during pointer movement

**Evidence:** `onCanvasPointerMove()` clones the starting `ProjectDoc` and calls `setDocBoth()` during drag operations. `cloneDoc()` uses JSON serialization.

**Impact:** every pointer movement can clone and rerender the full document. Larger rigs, more clips, and longer timelines may make dragging feel sluggish.

**Fix:** maintain transient drag transforms separately from the serialized document. Render the preview from transient state during pointer movement, then commit one document command on pointer-up. Avoid triggering autosave for every pointer move.

### 7.3 Asset/image cache cleanup is incomplete

**Evidence:** `imagesRef.current` is populated for loaded assets in `App.tsx`. The code shown does not reconcile and evict all cached image entries when switching projects or removing assets.

**Impact:** opening many projects can retain image/canvas objects longer than needed, increasing memory use.

**Fix:** reconcile the cache against active project asset IDs; release image references and renderer resources on project switch or asset deletion. Keep object URL revocation coordinated with IndexedDB blob reference counts and undo history.

### 7.4 Base64 conversion is an avoidable import cost

**Evidence:** `App.tsx` and `SliceStudio.tsx` convert File/Canvas content to base64; `api.uploadAsset()` decodes base64 back into bytes before storing a Blob.

**Impact:** this creates additional copies and memory overhead, especially when importing multiple images or slicing large images.

**Fix:** change the persistence API to accept `Blob`/`File` directly. Use `canvas.toBlob()` for generated parts. Keep asset bytes as Blob throughout the pipeline.

### 7.5 Compressed file size is not enough to protect image decoding

**Evidence:** import checks file size (10 MB) and image MIME, but does not appear to enforce a decoded pixel width/height/area limit.

**Impact:** a relatively small compressed file can decode to a very large bitmap and exhaust browser memory.

**Fix:** validate decoded dimensions and total pixel area, show a clear warning, and optionally offer downscaling. Keep project and export pixel limits separate from source-image limits.

## 8. Architecture and Maintainability

The current source is concentrated in:
- `src/App.tsx` — approximately 4,779 lines.
- `src/model.ts` — approximately 4,589 lines.
- `src/SliceStudio.tsx` — approximately 2,332 lines.

This is the largest long-term maintainability weakness.

### Recommended refactor

```text
src/
├── app/
│   ├── App.tsx
│   ├── providers/
│   └── routes/
├── features/
│   ├── projects/
│   ├── artwork/
│   ├── assets/
│   ├── rigging/
│   ├── animation/
│   ├── timeline/
│   ├── drawing/
│   ├── preview/
│   └── export/
├── engine/
│   ├── core/            # vectors, matrices, transforms
│   ├── rigging/         # bone hierarchy, constraints, IK
│   ├── animation/       # keyframe evaluation and playback
│   ├── scene/           # evaluated scene graph
│   └── renderers/
│       ├── canvas2d/
│       └── webgl/       # later, if mesh performance needs it
├── persistence/
│   ├── database/
│   ├── repositories/
│   ├── migrations/
│   └── archives/
├── workers/
├── shared/
└── styles/
```

Keep React components focused on UI. Keep the domain model renderer-independent. Keep Canvas/Pixi runtime objects out of serialized project data.

### State management

The current app uses React state and refs, with TanStack Query for the project list. That can work for a small editor, but the large top-level component makes responsibilities difficult to isolate. Refactor first into focused hooks/controllers. Introduce Zustand for shared document/editor state only where it reduces cross-panel coupling; do not put image Blobs, Canvas contexts, or Pixi objects into the store.

### Persistence

The custom IndexedDB layer has useful safeguards and tests, so it does not need to be replaced immediately. Add deep schemas and migration handling. Consider Dexie when database schema complexity grows, but preserve the existing asset-reference and transaction guarantees.

## 9. Export Improvements

Current supported animation exports are PNG sequence ZIP and spritesheet PNG + metadata ZIP. The README and UI explicitly state GIF/WebM are not available.

Recommended order:
1. Keep PNG sequence as the baseline deterministic export.
2. Add GIF encoding in a worker, with explicit palette/quality and transparency caveats.
3. Add WebM through frame-based encoding (WebCodecs where supported plus a compatible muxer), with capability checks and clear fallback messaging.
4. Reuse the exact same evaluator and render scene for every export format.
5. Test frame count, timing, alpha, loop metadata, dimensions, cancellation, and memory cleanup.

Do not rely solely on real-time canvas recording if deterministic frame timing is a requirement.

## 10. Testing Assessment

The repo has useful tests around:
- project archive import/export and malformed archives;
- asset history and blob retention;
- export size/ZIP limits;
- project switching and in-flight saves;
- one focused evaluator behavior.

The biggest gap is test coverage for the actual animation editor and rigging operations. There are no visible unit/integration tests for the slicing interactions, bone reparent/delete preservation, IK, mesh deformation, drawing tools, timeline drag editing, or full export workflows through the UI.

Add tests in this order:
1. Transform math and world/local conversions.
2. Reparent and delete-bone preservation.
3. Rotation interpolation, loop boundary, and keyframe edge cases.
4. Sequence registration and cel exposure.
5. Drawing operations and undo/redo.
6. Project schema validation and migrations.
7. Playwright end-to-end: import → slice → rig → animate → draw cel → save/reopen → export.
8. Golden-frame tests for preview/export consistency.

## 11. Recommended Priority Plan

### P0 — Stabilize existing work
- Fix reparent and delete-bone transform preservation.
- Fix shortest-angle interpolation.
- Add deep project validation and migration entry point.
- Add source image decoded-pixel limits.
- Change upload pipeline to pass Blob directly.
- Improve cache/resource cleanup.
- Add regression tests for all fixes.

### P1 — Make the editor genuinely usable
- Refactor large files into feature/engine modules.
- Add stage zoom/pan/fit and better hit testing.
- Add timeline drag-to-retime and multi-key selection.
- Add slot transform tracks: position, rotation, scale, opacity.
- Add a true frame drawing/cel editor.
- Add sequence registration/anchor tools.

### P2 — Complete hybrid rigging
- Add mesh data model and mesh editor.
- Add bone weights and skinning.
- Add two-bone IK for arms and legs.
- Add constraint visualization and controls.
- Add GIF and WebM export.

### P3 — Optional advanced capabilities
- AI-assisted segmentation and rig suggestions.
- More flexible templates and reusable rig presets.
- Multi-character scene, camera, audio, and lip-sync only if later required.

## 12. Recommended Technical Direction

- Keep **React + TypeScript + Vite + Tailwind**.
- Keep **Canvas 2D** while sprite and cel workflows are the primary focus.
- Introduce a renderer abstraction before adding mesh rendering; evaluate PixiJS/WebGL only when the mesh milestone needs it.
- Keep a renderer-independent animation evaluator.
- Use typed track variants for bone, slot, mesh, and cel animation.
- Store image/cel binary data as Blobs in IndexedDB.
- Add Zod or equivalent deep schemas and explicit project migrations.
- Refactor the monolithic UI into feature components and engine services.

## 13. Verification Limitation

I inspected the source and configuration statically. I attempted to install dependencies with `npm ci`, but the installation timed out and left an incomplete `node_modules`. Consequently, `npm run typecheck` could not complete because type packages were missing, and `npm test` could not start because Vitest was unavailable. This is an environment/dependency-install limitation during this review, **not evidence that the repository's CI fails**. The repository's CI workflow is configured to run tests, typecheck, and build on Node 22 and 24, but its actual latest run was not verified here.

## 14. Final Verdict

Pivora should be **improved incrementally, not rewritten**. Its strongest pieces are manual slicing, role-based sprite rigging, FK animation, local persistence, and portable archive/export foundations. Its weakest areas are hierarchy-edit correctness, incomplete project validation, missing true drawing/mesh/IK capabilities, limited timeline editing, and the concentration of core logic in very large source files.

The most valuable next step is a **P0 stabilization pass** focused on transform preservation, interpolation, data validation, and tests. Once these are reliable, build the true cel drawing workflow and richer timeline tracks. Mesh rigging and IK should come after the animation evaluator and data model are ready to support them cleanly.
