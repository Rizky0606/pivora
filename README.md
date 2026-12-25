# Pivora — 2D Character Rigging Studio

**Cut it. Rig it. Animate it frame by frame.**

Pivora is a local-first web editor for animating 2D characters two ways at
once: cut-out image parts rigged to bones, and frame-by-frame image
sequences — both on the same timeline. A frame sequence can stand alone or
be attached to a bone (a talking face on the head bone, a hand effect, …),
so hybrid cut-out + frame-by-frame animation is the core workflow, not an
afterthought.

The editor UI is currently in Indonesian; this README is in English.

## Features

- **Two input modes, one timeline**
  - Import pre-cut image parts (PNG/JPG/WebP, multiple files at once) and
    rig them with bones, slots, pivots, and z-order.
  - Import frame-by-frame image sequences with per-frame exposure
    (on 1s / on 2s / hold), loop control, and onion skin.
- **In-app artwork slicing ("Potong gambar")** — import one whole character
  image and cut it into body parts without leaving the app:
  - Rectangle crop or polygon/lasso selection with a transparent mask that
    follows the shape.
  - **Potong AI** can propose a transparent mask around a point on a source
    image. Download the MediaPipe model once per Slice Studio session, pick a
    point, preview the mask, then confirm to make a new part. The image is
    processed in the browser, not uploaded. Rectangle and polygon still work
    offline.
  - Each part gets a name and a body role (front view or side/profile
    near/far roles); parts keep their original registration, so together
    they reassemble the whole image.
  - "Buat rig dari bagian" builds the standard bone hierarchy from the
    parts, with per-role initial pivots.
  - Repair/patch tab: eraser, restore source pixels, manual patch painting
    with colour picking, and canvas expansion. The source image itself is
    never modified.
- **Rigging** — bone hierarchy, separate rest and animated poses, slot attachment,
  pivot editing, visibility/lock, and Undo/Redo. The stage supports zoom,
  pan, and direct bone selection. Without an animated constraint, dragging
  the two-bone IK handle writes ordinary pose keys for both bones.
- **Animated IK constraints** — in the lower bone inspector, add a clip-local
  two-bone constraint. Drag the gold target and teal pole in Pose mode,
  set local angle limits relative to the rest pose, or key the IK/FK blend.
  Foot lock holds the target in stage coordinates at full IK until the next
  target key. Playback and export both solve the constraint, without baking
  over bone keys.
- **Mesh deformation** — convert a sprite slot to a triangulated grid.
  Edit its vertices and paint bone weights in Rig mode; in Pose mode,
  drag vertices to keyframe deformation in the current clip. Each vertex
  can blend up to four bones, with any remaining weight following the slot.
  Preview, PNG sequence, and spritesheet export use the same textured mesh.
- **Animation** — integer-frame timeline, keyframes with smooth / linear /
  ease / step interpolation, beat markers for later sound sync, scheduled image
  swaps (e.g. open hand ↔ fist per beat), playback with looping. Preview
  bone poses interpolate between frames; exposures and exports stay
  frame-based. Bone keyframes can be drag-retimed; Ctrl/Cmd-click or Shift-click
  selects multiple keys to move together.
- **Scene** — import another character and its active rig motion from
  `.animproj`; place it in front of or behind existing objects. Set a
  screen-fixed background image, or key camera X/Y and zoom per clip.
  Preview and export use the same camera, independently of viewport zoom.
- **Reusable animations** — use **Cadangkan proyek** to save a library source,
  then **Scene → Pustaka animasi** to import selected clips into another
  project with the same FPS and a compatible rig. Existing clips aren't
  overwritten.
- **Audio timeline** — attach an imported PCM WAV to a clip, set its starting
  frame, source offset, volume, and mute. Lip-sync can generate open/closed
  mouth swaps from loudness; it does not recognize phonemes.
- **Built-in fantasy sample characters** use the bundled rigging sheet.
  **Muat sprite sheet contoh** in Slice Studio loads the separated parts,
  excluding the assembled reference. **Prompt aset → Salin prompt** copies
  the reusable two-panel prompt.
  - A standing/wave rig and a right-facing locomotion rig share the same
    three-quarter artwork. **Balik arah** mirrors the directional sample
    in both preview and export without changing the rig.
  - Six preset clips each — Diam (idle), Melambai (wave), Berjalan (walk),
    Berlari (run), Memukul (punch), Melompat (jump) — labelled
    **Depan** (front) / **Samping** (side) in the preset library.
  - Full joints (shoulder–elbow–wrist, hip–knee–ankle) and fingered hands
    with open/fist variants that switch per clip and beat.
  - The side sample's **Berjalan** and **Berlari** use a grounded in-place
    cycle with heel-to-toe roll, arm follow-through and editable bone keys.
    Existing sample clips with edited motion are left unchanged.
  - Applying a side preset to a rig that lacks near/far bones offers a
    one-click **Lengkapi rig samping & terapkan** (complete the side rig
    and apply): existing bones are mapped, missing shin/foot/wrist bones
    are added, and nothing you made is deleted.
  - **Reset contoh** restores either sample exactly as first created.
- **Canvas presets** — 1920×1080, 1080×1920, and 1024×1024 at 24 or 30 FPS,
  ready for landscape or vertical video.
- **Animation export** — PNG sequence (ZIP), spritesheet + JSON, GIF, or
  WebM (with Opus if the clip has an audible WAV track and the browser
  supports encoding). Each export renders the selected frames through the same
  evaluator as the stage. GIF and WebM offer quality presets, progress,
  cancellation, and either transparency or a chosen matte for transparent
  projects. These are rendered assets, not editable project backups.
- **Portable project backups** — download the active project and its imported
  image and WAV assets as a versioned `.animproj` archive, then import it as a new
  copy. Import never overwrites an existing project.

## Getting started

Requirements: Node.js 22 or 24 and npm.

```bash
npm install
npm run dev
```

Then open the URL Vite prints (by default <http://localhost:5173>). On
first run Pivora creates the two sample characters and opens the side-view
sample walking, so the walk/run gait is visible immediately.

### Scripts

| Command             | What it does                                  |
| ------------------- | --------------------------------------------- |
| `npm run dev`       | Start the Vite dev server with hot reload.    |
| `npm run build`     | Typecheck, then build to `dist/`.             |
| `npm run preview`   | Preview the production build locally.         |
| `npm run typecheck` | Run the TypeScript compiler without emitting. |
| `npm run test:e2e`  | Run the isolated Chromium editor workflow.     |

Run `npx playwright install chromium` once before running the browser test locally.

## Local-first storage

Pivora has no backend. The optional AI cut tool downloads model and
WASM files only after you request them. Projects, imported images and audio,
and clips are stored in your browser's **IndexedDB** (see
`src/api.ts`):

- one record per project holding the serialized editor document
  (bones, slots, attachments, clips, keyframes);
- imported image and WAV bytes stored as Blobs, referenced from the document by
  key — never as base64 inside the document.

Autosave persists every edit, so work survives a refresh. The **Lainnya**
menu shows the browser's estimated storage use and quota for all local
projects. Superseded editor-generated cel images no longer count toward
backup limits once no clip, slot, or artwork source uses them; Undo/Redo
can still restore them while the edit remains in history. Imported images
and unmarked legacy assets are kept. Clearing the
browser's site data deletes the projects, so export anything you want to
 keep. A versioned `.animproj` backup carries the editable project document
 and its imported images; importing it creates a separate project copy and
 does not replace the source or any existing project. PNG sequence and
 spritesheet exports contain rendered animation frames only and are not
project backups. Backups support up to 1,000 images, 10 MiB per image, 50 MiB
of total uncompressed archive content, an 8 MiB project document, a 1 MiB
manifest, and a 52 MiB input ZIP. Imported PNG/JPEG/WebP images are limited to
8,192 pixels per edge and 32 million pixels total, checked from the encoded
header before decoding. Invalid or oversized archives are rejected without
replacing existing projects. The sample characters are drawn
procedurally in code (`src/sampleArtwork.ts`), so the repo ships
no binary artwork.

## Project structure

```text
pivora/
├── index.html            # Vite entry page
├── public/
│   └── favicon.svg
├── src/
│   ├── main.tsx          # React root + query client
│   ├── App.tsx           # Editor shell: stage, timeline, inspector, export
│   ├── SliceStudio.tsx   # "Potong gambar" slicing & patch workspace
│   ├── model.ts          # Domain model, animation evaluator, sample
│   │                     #   characters, preset clips, PNG/ZIP export
│   ├── api.ts            # IndexedDB storage (projects + image blobs)
│   ├── projectArchive.ts # Versioned portable project archive import/export
│   ├── platform.tsx      # Safe-area scrim + file-reading helpers
│   └── theme.css         # Tailwind v4 theme tokens (dark editor UI)
├── vite.config.ts
└── tsconfig.json
```

### Keyframing for natural motion

- Block clear poses first: contact, down, passing, and up for a walk; anticipation, action, and recovery for a one-shot.
- New keyframes and built-in presets default to **Smooth**. Existing saved interpolation choices are preserved.
- Set timing before adding detail. Shorten contact/action beats and lengthen swings or recovery; uneven frame spacing creates acceleration and deceleration.
- Use **Smooth** interpolation for flowing arcs and cyclic motion, **Ease in-out** when a pose should settle, **Linear** for constant speed, and **Step** for a held pose or abrupt change.
- Add overlap and counter-motion: hips lead, chest/head follow; arms counter-swing against the same-side leg. Keep planted feet fixed during contact to avoid sliding.
- Check the loop boundary, joint pivots, part overlap, and silhouette at playback speed. Use more keys only where the motion changes direction or timing.

- Draw on the stage from a sequence slot's **Gambar cel frame aktif** button. Brush and eraser edits support stroke-level Undo/Redo (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`) while the stage is focused. **Simpan cel** commits the drawing as one project edit.
- Duplicate an exposure to reuse its image until either copy is edited. Set per-exposure registration X/Y to align drawings without moving the slot or changing its pivot.
- In the expanded timeline, copy selected bone and slot keys with `Ctrl/Cmd+C` and paste at the playhead with `Ctrl/Cmd+V`; pasted keys keep their relative timing and never overwrite existing keys. Use the curve buttons to change interpolation for the selection and `+`/`−` to zoom.

The animation model is `Bone → Slot → Attachment`, where an attachment is
either a single sprite (cut-out part) or a frame sequence. Export time is
canonical integer frames; rotations are degrees in the document. Preview
and export share the evaluator in `src/animationEvaluator.ts` and the
Canvas renderer in `src/canvasRenderer.ts`; playback
samples bone poses at fractional frames, while exposures and exports stay
discrete.

## Known limitations

- 2D only. Mesh topology is a fixed grid per slot; vertex positions and bone
  weights are editable, but triangles cannot be added or removed individually.
  Built-in walk/run clips remain in-place FK cycles. IK controls independent
  two-bone chains (no overlapping chains or full-body solver). A locked
  target may still be unreachable because of limb length or angle limits.
- AI proposes a mask for one selected object; it does not identify all body
  parts or build a rig. Repairing missing pixels requires manual painting.
  Each clip supports one PCM WAV track. Only WebM includes audio.
- GIF follows the clip loop setting, rounds frame timing to centiseconds,
  supports up to 50 FPS, and uses 1-bit transparency. WebM uses WebCodecs (VP9 or VP8), so encoder
  support depends on the browser and requested resolution; alpha playback
  depends on the player. There is no MP4 export. PNG sequence remains the
  lossless option for compositing.
- GIF: at most 2,048 px per edge, 180 million pixels across the frame range,
  and 64 MiB output. WebM: at most 4,096 px per edge, 1 billion pixels across
  the range, and 128 MiB output. Reduce the scale or range if needed.
  Use `.animproj` to back up the editable project and its images.

## Copyright

Copyright © the repository owner. All rights reserved. No open-source
license is granted by this repository at this time.
