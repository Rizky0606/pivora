<div align="center">

# Pivora

### 2D Character Rigging Studio

**Cut it. Rig it. Animate it frame by frame.**

![React](https://img.shields.io/badge/React-19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Canvas](https://img.shields.io/badge/Canvas_2D-Renderer-FF6B35?style=for-the-badge)

</div>

Pivora is a **local-first 2D character animation studio** that brings two workflows into one timeline:

1. **Cut-out animation** — slice a character image into parts, attach those parts to bones, pose the rig, and animate it.
2. **Frame-by-frame animation** — import image sequences, use onion skinning, and mix traditional frames with rigged motion.

Projects stay in the browser through IndexedDB, so the studio can be used without an account or a project server.

## Highlights

- **Hybrid animation model** — frame-by-frame sequences and cut-out rigs are both first-class workflows, not separate editors.
- **Bone → Slot → Attachment rigging** — a sprite-oriented hierarchy designed for 2D characters rather than adapted from a 3D tool.
- **Source-preserving slicing** — rectangular and polygon cut-outs keep the original artwork intact while parts are edited and assembled.
- **Forward-kinematics posing** — build reusable character poses and animate transformations on the timeline.
- **Onion skinning** — compare neighbouring frames while refining traditional animation.
- **Local-first storage** — project data and image blobs are stored in IndexedDB; portable project archives support backup and transfer.
- **Production export** — export PNG sequences and spritesheets for games, video, and other animation pipelines.
- **CPU-friendly renderer** — Canvas 2D keeps the editor responsive without requiring a GPU-heavy 3D scene.

## Workflow

```text
Import artwork
      ↓
Slice character parts or import a frame sequence
      ↓
Assemble the character and build the bone hierarchy
      ↓
Pose, keyframe, and refine with onion skinning
      ↓
Preview the animation
      ↓
Export a PNG sequence or spritesheet
```

## Tech stack

| Area | Technology |
| --- | --- |
| UI | React 19, TypeScript, Tailwind CSS |
| Build tool | Vite 6 |
| Rendering | Canvas 2D |
| Storage | IndexedDB |
| Data layer | TanStack Query |
| Media utilities | gifenc, Mediabunny, MediaPipe Tasks Vision |
| Testing | Vitest, Playwright |

## Getting started

### Requirements

- Node.js 22 or 24
- npm

### Run locally

```bash
git clone https://github.com/Rizky0606/pivora.git
cd pivora
npm install
npm run dev
```

Vite will print the local development URL in the terminal.

### Quality checks

```bash
npm run typecheck
npm test
npm run test:e2e
npm run build
npm run preview
```

## Project documentation

- [Product requirements](01_PRD.md)
- [Architecture](02_ARCHITECTURE.md)
- [Asset standard](03_ASSET_STANDARD.md)
- [Character assembly](04_CHARACTER_ASSEMBLY.md)
- [Rigging](05_RIGGING.md)
- [Frame animation](06_FRAME_ANIMATION.md)
- [Motion retargeting](07_MOTION_RETARGETING.md)
- [Data model](08_DATA_MODEL.md)
- [UI/UX](09_UI_UX.md)
- [Testing](10_TESTING.md)
- [Implementation roadmap](12_IMPLEMENTATION_ROADMAP.md)

## Design principles

- **Local-first by default** — creative work should not depend on an account or remote project storage.
- **Never overwrite source artwork** — slicing and assembly remain reversible.
- **One timeline, two crafts** — rigged cut-out animation and frame-by-frame animation belong together.
- **Preview/export parity** — what the animator sees should match the exported result.
- **Incremental evolution** — improve the editor in measured steps instead of rewriting it.

## Status

Pivora is under active development. The core editor, rigging model, frame workflow, local storage, and export pipeline are present; visual quality, rigging ergonomics, and animation tooling continue to be refined.

## License

No license has been selected yet. Please contact the repository owner before reusing or redistributing the code.
