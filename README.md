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
  - Each part gets a name and a body role (front view or side/profile
    near/far roles); parts keep their original registration, so together
    they reassemble the whole image.
  - "Buat rig dari bagian" builds the standard bone hierarchy from the
    parts, with per-role initial pivots.
  - Repair/patch tab: eraser, restore source pixels, manual patch painting
    with colour picking, and canvas expansion. The source image itself is
    never modified.
- **Rigging** — bone hierarchy with rest pose kept separate from the
  animated pose, slot attachment to bones, pivot editing (drag or numeric),
  visibility/lock, undo/redo.
- **Animation** — integer-frame timeline, keyframes with smooth / linear /
  ease / step interpolation, beat markers for later sound sync, scheduled image
  swaps (e.g. open hand ↔ fist per beat), playback with looping. Preview
  bone poses interpolate between frames; exposures and exports stay frame-based.
- **Built-in sample characters** (procedurally drawn, no image files):
  - Front-facing sample and a side-view (profile) sample facing right,
    with a **Balik arah** (flip direction) button to face left — preview
    and export flip together, the rig is untouched.
  - Six preset clips each — Diam (idle), Melambai (wave), Berjalan (walk),
    Berlari (run), Memukul (punch), Melompat (jump) — labelled
    **Depan** (front) / **Samping** (side) in the preset library.
  - Full joints (shoulder–elbow–wrist, hip–knee–ankle) and fingered hands
    with open/fist variants that switch per clip and beat.
  - Applying a side preset to a rig that lacks near/far bones offers a
    one-click **Lengkapi rig samping & terapkan** (complete the side rig
    and apply): existing bones are mapped, missing shin/foot/wrist bones
    are added, and nothing you made is deleted.
  - **Reset contoh** restores either sample exactly as first created.
- **Canvas presets** — 1920×1080, 1080×1920, and 1024×1024 at 24 or 30 FPS,
  ready for landscape or vertical video.
- **Export for animated video** — transparent PNG sequence (ZIP, sequential
  frame names) or spritesheet + JSON metadata. Preview samples bone poses
  between frames during playback; image exposures and exported frames stay
  on the project FPS. These are rendered animation assets, not editable
  project backups.
- **Portable project backups** — download the active project and its imported
  image assets as a versioned `.animproj` archive, then import it as a new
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

## Local-first storage

Pivora has no backend and makes no network calls. Projects, imported
images, and clips are stored in your browser's **IndexedDB** (see
`src/api.ts`):

- one record per project holding the serialized editor document
  (bones, slots, attachments, clips, keyframes);
- imported image bytes stored as Blobs, referenced from the document by
  key — never as base64 inside the document.

Autosave persists every edit, so work survives a refresh. Clearing the
browser's site data deletes the projects, so export anything you want to
 keep. A versioned `.animproj` backup carries the editable project document
 and its imported images; importing it creates a separate project copy and
 does not replace the source or any existing project. PNG sequence and
 spritesheet exports contain rendered animation frames only and are not
project backups. Backups support up to 100 images, 10 MiB per image, 50 MiB
of total uncompressed archive content, an 8 MiB project document, a 1 MiB
manifest, and a 52 MiB input ZIP. Invalid or oversized archives are rejected
without replacing existing projects. The sample characters are drawn
procedurally in code (`src/model.ts`), so the repo ships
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

The animation model is `Bone → Slot → Attachment`, where an attachment is
either a single sprite (cut-out part) or a frame sequence. Export time is
canonical integer frames; rotations are degrees in the document. Preview
and export share `evaluate()` + `drawScene()` in `src/model.ts`; playback
samples bone poses at fractional frames, while exposures and exports stay
discrete.

## Known limitations

- 2D cut-out only — no 3D, mesh deformation, or IK yet; walk/run are
  in-place FK cycles whose ground contact is keyframed, not solved.
- No AI segmentation/auto-rigging, background removal, multi-character
  scene mode, camera, or audio yet; patching sliced artwork is manual
  painting, not automatic reconstruction.
- No GIF/WebM export yet — export a transparent PNG sequence and composite
  it with background, voice, and subtitles in your video pipeline. PNG and
  spritesheet exports are animation renders, not editable project backups;
  use the versioned `.animproj` archive to preserve a project and its images.

## Copyright

Copyright © the repository owner. All rights reserved. No open-source
license is granted by this repository at this time.
