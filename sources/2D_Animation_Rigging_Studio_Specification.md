# 2D Animation Rigging Studio
## Complete Project Specification, Architecture & Implementation Plan

**Version:** 1.0  
**Platform:** Web application  
**Product type:** Local-first 2D animation editor  
**Primary language:** TypeScript  
**Status:** Planning baseline

---

# 1. Product Overview

2D Animation Rigging Studio is a browser-based editor for creating 2D character animations from imported images and individually drawn frames. It combines three animation techniques:

1. **Sprite / cut-out rigging** — body parts are separate image layers attached to a skeletal hierarchy.
2. **Mesh rigging** — image regions are represented by deformable meshes influenced by bones.
3. **Frame-by-frame animation** — individual images are drawn or imported for selected frames.

The three techniques can coexist in one character and one animation timeline. A character may use bone animation for the body, mesh deformation for a flexible tail, and frame sequences for facial expressions.

The application is intended for personal use. It should be reliable, understandable, local-first, and extensible rather than attempting to reproduce every feature of professional animation suites.

## 1.1 Product goals

- Import PNG, JPG, and WebP images.
- Create transparent body-part assets through manual cropping, polygon selection, and masking.
- Organize artwork into layers and groups.
- Create bones, joints, and parent-child hierarchies.
- Attach image parts to bones.
- Support basic mesh deformation and bone weights.
- Animate transforms using keyframes and interpolation.
- Draw simple frame-by-frame artwork using basic brush and eraser tools.
- Support onion skin and frame exposure.
- Combine rig, mesh, and frame tracks in a single timeline.
- Preview animations in real time.
- Export PNG sequences, spritesheets, GIF, and WebM.
- Save and reopen editable projects locally.

## 1.2 Non-goals for MVP

- 3D modeling or animation.
- Full Photoshop/Krita-style painting.
- Advanced vector illustration.
- Automatic AI segmentation or automatic rigging.
- Automatic lip-sync or motion capture.
- Audio mixing and video editing.
- Cloud collaboration and account management.
- Mobile-first editing interface.

## 1.3 Product principles

1. **Local-first:** project files and source assets remain on the user's device.
2. **Non-destructive:** imported source images are preserved; edits are represented as project data.
3. **Predictable:** timeline playback and export must use the same deterministic animation evaluation.
4. **Modular:** renderer, rigging, timeline, drawing, persistence, and export are independent modules.
5. **Progressive complexity:** simple sprite rigging is easy; mesh rigging is available as an advanced mode.
6. **Reusable characters:** a character rig can be reused across multiple animation clips.
7. **Recoverable work:** autosave, undo/redo, and crash recovery are first-class features.

---

# 2. User Workflow

## 2.1 Main workflow

1. Create a project and set canvas dimensions and FPS.
2. Import a character illustration.
3. Split the illustration into parts manually.
4. Arrange the parts in the correct layer order.
5. Set each part's pivot point.
6. Create a bone hierarchy.
7. Attach sprites to bones, or create a mesh for deformable artwork.
8. Test the rig in pose mode.
9. Create animation clips such as Idle, Walk, Run, or Jump.
10. Add keyframes to bone, mesh, and frame tracks.
11. Draw or import frame sequences where needed.
12. Preview, adjust timing, and loop the animation.
13. Export a video, GIF, spritesheet, or image sequence.
14. Save the editable project.

## 2.2 Suggested workspace flow

- **Project Setup:** canvas, FPS, background, asset import.
- **Artwork:** crop, slice, layer order, pivot, masks.
- **Rigging:** bones, joints, constraints, attachments, mesh.
- **Animation:** clips, tracks, keyframes, drawing frames.
- **Preview & Export:** playback, output settings, export queue.

---

# 3. Functional Requirements

Priority labels:
- **P0:** required for a usable MVP.
- **P1:** important next increment.
- **P2:** advanced / later.

## 3.1 Project management

| ID | Requirement | Priority |
|---|---|---|
| PM-01 | Create, rename, open, and delete projects | P0 |
| PM-02 | Set canvas width, height, FPS, and background | P0 |
| PM-03 | Save project locally | P0 |
| PM-04 | Autosave and recovery snapshot | P0 |
| PM-05 | Duplicate project | P1 |
| PM-06 | Import/export portable project archive | P0 |
| PM-07 | Project metadata and version migration | P1 |

## 3.2 Asset and artwork editor

| ID | Requirement | Priority |
|---|---|---|
| AS-01 | Import PNG, JPG, and WebP | P0 |
| AS-02 | Import multiple files | P0 |
| AS-03 | Crop rectangular region into a new part | P0 |
| AS-04 | Polygon selection and mask | P0 |
| AS-05 | Eraser and basic brush | P0 |
| AS-06 | Layer ordering and grouping | P0 |
| AS-07 | Rename, hide, lock, duplicate, delete layer | P0 |
| AS-08 | Transform: position, rotation, scale, opacity | P0 |
| AS-09 | Editable pivot point | P0 |
| AS-10 | Undo/redo for artwork operations | P0 |
| AS-11 | Background removal | P2 |
| AS-12 | Advanced selection tools | P2 |

**Important artwork rule:** cropping a limb from a flattened character image may leave a hole in the original artwork. The editor should support a practical workflow: duplicate the source image, crop the visible limb, and use a patch/underpainting layer to cover the removed area. Do not promise automatic reconstruction in MVP.

## 3.3 Rigging

| ID | Requirement | Priority |
|---|---|---|
| RG-01 | Create, move, rename, and delete bones | P0 |
| RG-02 | Parent-child bone hierarchy | P0 |
| RG-03 | Attach sprite layers to bones | P0 |
| RG-04 | Bone pivot and local transform | P0 |
| RG-05 | Joint constraints and rotation limits | P1 |
| RG-06 | Pose/test mode | P0 |
| RG-07 | Sprite rig mode | P0 |
| RG-08 | Mesh creation from an image region | P1 |
| RG-09 | Bone weight painting | P1 |
| RG-10 | Mesh deformation / skinning | P1 |
| RG-11 | IK solver for 2-bone limbs | P1 |
| RG-12 | Rig template / reusable skeleton | P1 |
| RG-13 | Rig validation and diagnostics | P1 |

MVP rigging should begin with rigid sprite attachments. Mesh deformation should be introduced after the coordinate system, bone hierarchy, and animation evaluation are stable.

## 3.4 Animation and timeline

| ID | Requirement | Priority |
|---|---|---|
| AN-01 | Create, rename, duplicate, and delete animation clips | P0 |
| AN-02 | Timeline with frame ruler | P0 |
| AN-03 | Bone transform keyframes | P0 |
| AN-04 | Position, rotation, scale, opacity channels | P0 |
| AN-05 | Linear and ease interpolation | P0 |
| AN-06 | Playback, pause, stop, loop | P0 |
| AN-07 | FPS and clip duration | P0 |
| AN-08 | Frame-by-frame image track | P0 |
| AN-09 | Duplicate, delete, and reorder frames | P0 |
| AN-10 | Onion skin previous/next frames | P0 |
| AN-11 | Mesh vertex/weight animation support | P1 |
| AN-12 | IK target animation | P1 |
| AN-13 | Bezier/custom easing curves | P1 |
| AN-14 | Motion presets | P1 |
| AN-15 | Copy/paste keyframes and tracks | P1 |

## 3.5 Drawing tools

Basic drawing scope:
- Brush with size and opacity.
- Eraser.
- Color picker.
- Undo/redo.
- Frame duplication.
- Onion skin.
- Import image as frame.
- Clear frame.

The drawing system is not intended to replace a dedicated digital painting application.

## 3.6 Export

| ID | Requirement | Priority |
|---|---|---|
| EX-01 | PNG sequence with transparency | P0 |
| EX-02 | Spritesheet PNG | P0 |
| EX-03 | Spritesheet metadata JSON | P0 |
| EX-04 | GIF export | P0 |
| EX-05 | WebM export | P0 |
| EX-06 | Export range and scale settings | P0 |
| EX-07 | Background and transparency settings | P0 |
| EX-08 | Export progress and cancellation | P1 |
| EX-09 | Export preset profiles | P1 |

Export must render frames through the same animation evaluator used by the preview. This prevents differences between preview and exported output.

---

# 4. Technical Stack

## 4.1 Recommended stack

| Area | Technology | Responsibility |
|---|---|---|
| UI | React | Application interface |
| Language | TypeScript | Type safety |
| Build | Vite | Development and bundling |
| Styling | Tailwind CSS | UI styling |
| Components | shadcn/ui or Radix primitives | Accessible controls |
| State | Zustand | Editor state and UI state |
| Rendering | PixiJS | Canvas renderer, sprites, textures |
| Math | gl-matrix or small custom math layer | Vectors and matrices |
| Timeline | Custom React components | Tracks, ruler, keyframes |
| Drawing | Canvas 2D API | Brush, eraser, masks |
| Persistence | Dexie.js + IndexedDB | Local project database |
| Archive | JSZip | Project import/export |
| GIF | gif.js or maintained worker-based encoder | GIF output |
| Video | WebCodecs where supported; MediaRecorder fallback | WebM output |
| Testing | Vitest + React Testing Library | Unit/component tests |
| E2E | Playwright | Workflow tests |
| Lint | ESLint | Static analysis |
| Format | Prettier | Consistent formatting |

## 4.2 Why PixiJS

PixiJS is the rendering layer, not the complete animation system. It is suitable for:
- Rendering many sprites and textures.
- Transforming display objects.
- Layered 2D scenes.
- Viewport interaction.
- GPU-accelerated rendering where available.

The application must implement its own domain systems for:
- Bone hierarchy.
- Transform propagation.
- IK.
- Mesh construction and skinning.
- Keyframe evaluation.
- Timeline.
- Frame exposure.
- Project serialization.

Do not couple the data model directly to PixiJS display objects. Keep the model renderer-independent so the project format remains stable if the renderer changes.

## 4.3 Suggested dependencies

Install only what is needed for each milestone. Avoid adding a large animation framework before validating the custom data model.

Core:
- react
- react-dom
- typescript
- vite
- pixi.js
- zustand
- dexie
- zod
- jszip
- lucide-react

Development:
- vitest
- @testing-library/react
- @testing-library/user-event
- playwright
- eslint
- prettier

Optional later:
- @pixi/react, only if it simplifies integration without making engine ownership unclear.
- gl-matrix, if custom math utilities become cumbersome.
- Comlink, if worker communication needs a typed abstraction.
- A maintained GIF encoder.
- WebCodecs support detection and fallback implementation.

Pin versions and verify current browser compatibility during implementation.

---

# 5. System Architecture

## 5.1 High-level architecture

```text
React Application
│
├── Application Shell
│   ├── Project Browser
│   ├── Workspace Navigation
│   ├── Toolbar
│   ├── Panels
│   └── Dialogs
│
├── Editor State (Zustand)
│   ├── Active Project
│   ├── Selection
│   ├── Tool State
│   ├── Timeline State
│   └── History State
│
├── Domain Model (renderer-independent)
│   ├── Project
│   ├── Assets
│   ├── Layers
│   ├── Rig
│   ├── Animation Clips
│   └── Export Settings
│
├── Animation Core
│   ├── Transform Math
│   ├── Bone Hierarchy
│   ├── Constraints
│   ├── IK Solver
│   ├── Mesh Skinning
│   ├── Keyframe Evaluation
│   └── Frame Track Evaluation
│
├── Rendering Adapter
│   ├── Pixi Scene
│   ├── Sprite Renderer
│   ├── Mesh Renderer
│   ├── Selection Overlay
│   └── Onion Skin Renderer
│
├── Drawing Engine
│   ├── Brush
│   ├── Eraser
│   ├── Mask
│   └── Frame Canvas
│
├── Persistence
│   ├── IndexedDB / Dexie
│   ├── Autosave
│   ├── Recovery
│   └── Project Archive
│
└── Export Pipeline
    ├── Frame Evaluator
    ├── Offscreen Render
    ├── PNG Encoder
    ├── Spritesheet Packer
    ├── GIF Encoder
    └── WebM Encoder
```

## 5.2 Architectural boundaries

- React owns panels, menus, inspectors, dialogs, and timeline controls.
- PixiJS owns the visual stage and rendering of scene objects.
- Domain model owns project meaning and serializable data.
- Animation core evaluates time into poses and frame selections.
- Persistence stores domain data and binary assets.
- Export consumes evaluated poses and renders frames without mutating editor state.

**Never store PixiJS objects, DOM nodes, Canvas contexts, ImageBitmap instances, or callbacks inside the persistent project JSON.**

## 5.3 Coordinate system

Define one consistent coordinate system:
- Project coordinates use pixels.
- Origin is at the canvas top-left.
- Positive X points right.
- Positive Y points down.
- Angles are stored in radians internally.
- UI may display degrees.
- Bone transforms are local to their parent.
- Render transforms are derived from the hierarchy.

Use explicit conversion functions between screen coordinates and project coordinates. Zoom and pan must not alter stored project transforms.

## 5.4 Animation evaluation

For a requested time/frame:
1. Resolve the active animation clip.
2. Evaluate keyframe channels at the requested time.
3. Apply interpolation.
4. Build local transforms.
5. Propagate world transforms through the bone hierarchy.
6. Solve enabled IK constraints in a documented order.
7. Apply skinning/deformation.
8. Resolve frame-track exposure.
9. Produce a render pose.
10. Render the pose.

Preview and export must call the same evaluator.

## 5.5 Worker strategy

Use Web Workers for expensive, isolated work:
- GIF encoding.
- Spritesheet packing where practical.
- Large image processing.
- WebM frame encoding where supported.
- Thumbnail generation.

Keep UI interaction and the first version of the scene renderer on the main thread. Add workers only when profiling demonstrates a need.

---

# 6. Rigging System Design

## 6.1 Sprite rig

Each image part is a sprite attachment with:
- Asset reference.
- Local position.
- Local rotation.
- Local scale.
- Pivot.
- Opacity.
- Z-order.
- Parent bone reference.

A sprite attached to a bone inherits the bone's world transform.

## 6.2 Bone hierarchy

Example:

```text
Root
└── Hips
    ├── Spine
    │   ├── Chest
    │   │   ├── Neck
    │   │   │   └── Head
    │   │   ├── LeftShoulder
    │   │   │   └── LeftUpperArm
    │   │   │       └── LeftForearm
    │   │   │           └── LeftHand
    │   │   └── RightShoulder
    │   │       └── RightUpperArm
    │   │           └── RightForearm
    │   │               └── RightHand
    │   ├── LeftThigh
    │   │   └── LeftShin
    │   │       └── LeftFoot
    │   └── RightThigh
    │       └── RightShin
    │           └── RightFoot
```

## 6.3 Joint constraints

Initial constraint types:
- Rotation min/max.
- Fixed rotation.
- Optional translation lock.
- IK chain definition.

Constraints must be data-driven and serializable.

## 6.4 Two-bone IK

Implement a simple two-bone IK solver for common arms and legs:
- Root joint position.
- Middle joint position.
- End-effector target.
- Segment lengths.
- Bend direction.
- Optional pole vector.

The solver should handle unreachable targets by clamping to a valid distance. IK must not mutate source keyframes; it produces an evaluated pose.

## 6.5 Mesh rig

Mesh rig is a P1 feature:
1. Select an image region.
2. Generate or manually edit a simple triangulated mesh.
3. Assign vertex weights to bones.
4. Normalize weights.
5. Evaluate linear blend skinning.
6. Render the deformed mesh.

Start with a modest mesh and simple weight painting. Do not implement sophisticated automatic topology generation in MVP.

Potential future improvements:
- Better triangulation.
- Weight smoothing.
- Pin constraints.
- Mesh subdivision.
- Corrective shapes.

---

# 7. Animation Timeline Design

## 7.1 Track types

```text
Animation Clip
├── Bone Transform Tracks
│   ├── Root Position
│   ├── Body Rotation
│   ├── Head Rotation
│   └── Arm / Leg Transforms
├── Mesh Tracks
│   └── Mesh Deformation
└── Frame Tracks
    ├── Facial Expression
    ├── Hand Drawing
    └── Effects
```

## 7.2 Keyframe data

Each keyframe should have:
- Frame or time.
- Value.
- Interpolation mode.
- Optional incoming/outgoing tangent for Bezier.
- Stable ID.

Use integer frame indices as the canonical timeline representation. Convert to seconds using clip FPS. This avoids floating-point drift in frame editing.

## 7.3 Playback

Playback requirements:
- Play, pause, stop.
- Loop toggle.
- Current frame display.
- Start/end range.
- FPS display.
- Playback speed.
- Scrubbing.
- Drop-frame handling policy.

For preview, use requestAnimationFrame and a monotonic clock. Do not assume every browser frame equals one animation frame. The evaluator should derive the current animation frame from elapsed time.

## 7.4 Onion skin

Onion skin should render nearby frame drawings with reduced opacity:
- Previous frame(s).
- Next frame(s).
- Configurable range.
- Distinct visual tint is optional.
- Must not affect export unless explicitly requested.

---

# 8. Data Model

Use Zod schemas for validation at project import boundaries. Types below are conceptual TypeScript contracts; refine them during implementation.

## 8.1 Project model

```ts
type Project = {
  schemaVersion: number;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  settings: {
    width: number;
    height: number;
    fps: number;
    background: string | null;
  };
  assets: Asset[];
  layers: Layer[];
  rig: Rig;
  clips: AnimationClip[];
};
```

## 8.2 Asset

```ts
type Asset = {
  id: string;
  name: string;
  mimeType: string;
  width: number;
  height: number;
  storageKey: string;
  sourceAssetId?: string;
  createdAt: string;
};
```

Binary image data belongs in IndexedDB blobs, not base64 strings inside project JSON. `storageKey` references the binary record.

## 8.3 Layer

```ts
type Layer = {
  id: string;
  name: string;
  type: "sprite" | "group" | "frameTrack" | "mesh";
  parentId: string | null;
  visible: boolean;
  locked: boolean;
  opacity: number;
  zIndex: number;
  assetId?: string;
  boneId?: string | null;
  transform: Transform2D;
  pivot: Vec2;
};
```

## 8.4 Transform and vectors

```ts
type Vec2 = { x: number; y: number };

type Transform2D = {
  x: number;
  y: number;
  rotation: number; // radians
  scaleX: number;
  scaleY: number;
};
```

## 8.5 Rig and bones

```ts
type Rig = {
  id: string;
  name: string;
  rootBoneId: string;
  bones: Bone[];
  constraints: Constraint[];
  meshes: MeshBinding[];
};

type Bone = {
  id: string;
  name: string;
  parentId: string | null;
  length: number;
  localTransform: Transform2D;
  rotationLimit?: { min: number; max: number };
  visible: boolean;
};

type Constraint =
  | {
      id: string;
      type: "rotationLimit";
      boneId: string;
      min: number;
      max: number;
    }
  | {
      id: string;
      type: "twoBoneIK";
      rootBoneId: string;
      middleBoneId: string;
      endBoneId: string;
      target: Vec2;
      bendDirection: -1 | 1;
    };
```

## 8.6 Animation clip

```ts
type AnimationClip = {
  id: string;
  name: string;
  fps: number;
  durationFrames: number;
  loop: boolean;
  tracks: AnimationTrack[];
};

type AnimationTrack = {
  id: string;
  name: string;
  targetId: string;
  type: "transform" | "mesh" | "frame";
  channels?: KeyframeChannel[];
  exposures?: FrameExposure[];
};

type KeyframeChannel = {
  property: "x" | "y" | "rotation" | "scaleX" | "scaleY" | "opacity";
  keyframes: Keyframe[];
};

type Keyframe = {
  id: string;
  frame: number;
  value: number;
  interpolation: "step" | "linear" | "easeIn" | "easeOut" | "easeInOut" | "bezier";
};

type FrameExposure = {
  id: string;
  startFrame: number;
  duration: number;
  assetId: string;
};
```

## 8.7 Mesh data

```ts
type MeshBinding = {
  id: string;
  layerId: string;
  vertices: Vec2[];
  triangles: number[];
  weights: Array<{
    vertexIndex: number;
    boneWeights: Array<{ boneId: string; weight: number }>;
  }>;
};
```

## 8.8 Persistence model

Use IndexedDB stores:
- `projects`: project metadata and serialized project data.
- `assets`: binary Blob records keyed by asset ID.
- `thumbnails`: generated preview thumbnails.
- `snapshots`: autosave/recovery snapshots.
- `settings`: application preferences.

Use transactions for operations that update project metadata and associated assets. Keep schema migrations explicit.

## 8.9 Project archive

Portable archive:

```text
my-character.animproj
├── manifest.json
├── project.json
├── assets/
│   ├── original/
│   └── processed/
└── thumbnails/
```

The `.animproj` file is a ZIP archive with a documented manifest. Import must validate schema version, paths, file sizes, MIME types, and references before loading.

---

# 9. UI/UX Specification

## 9.1 Visual direction

- Dark, clean, modern interface.
- Compact panels suitable for desktop browsers.
- Neutral gray surfaces with restrained blue accent.
- Clear selection and hover states.
- Minimal decorative effects.
- Keyboard shortcuts.
- Resizable panels.
- Tooltips for editor tools.
- Empty states and contextual help.

## 9.2 Main application layout

```text
┌──────────────────────────────────────────────────────────────┐
│ Logo | Project | Save | Undo | Redo | Workspace | Export     │
├──────────┬─────────────────────────────────┬─────────────────┤
│ Tools    │                                 │ Inspector       │
│          │                                 │                 │
│ Select   │          Canvas / Stage         │ Transform       │
│ Move     │                                 │ Pivot           │
│ Rotate   │                                 │ Layer           │
│ Bone     │                                 │ Bone properties │
│ Draw     │                                 │ Constraints     │
│ Eraser   │                                 │                 │
│          │                                 │                 │
├──────────┴─────────────────────────────────┴─────────────────┤
│ Timeline / Layers / Tracks                                    │
│ Frame ruler                                                   │
│ Bone tracks                                                   │
│ Frame tracks                                                  │
│ Playback controls                                             │
└──────────────────────────────────────────────────────────────┘
```

## 9.3 Main panels

### Topbar
- Project name.
- Save status.
- Undo / redo.
- Workspace switcher.
- Preview.
- Export.

### Left toolbar
- Select.
- Move.
- Rotate.
- Scale.
- Crop.
- Polygon selection.
- Bone.
- Joint.
- Brush.
- Eraser.
- Hand / pan.

### Asset panel
- Imported assets.
- Character parts.
- Frames.
- Search.
- Thumbnail view.
- Drag asset to canvas.

### Canvas
- Checkerboard transparency.
- Zoom and pan.
- Selection bounds.
- Transform handles.
- Bone overlays.
- Pivot handles.
- Mesh vertices.
- Onion skin.
- Safe canvas boundary.

### Inspector
Context-sensitive properties:
- Transform.
- Pivot.
- Opacity.
- Layer visibility and lock.
- Bone parent and length.
- Joint limits.
- Mesh weights.
- Selected keyframe interpolation.

### Timeline
- Frame ruler.
- Track list.
- Keyframe markers.
- Exposure blocks.
- Playhead.
- Range markers.
- Zoom and horizontal scroll.
- Playback controls.

## 9.4 Workspaces

1. **Artwork:** image slicing, layer management, pivots.
2. **Rigging:** bones, joints, attachments, mesh.
3. **Animation:** timeline, keyframes, frame drawing.
4. **Preview:** clean playback and export preparation.

## 9.5 Essential shortcuts

| Shortcut | Action |
|---|---|
| Ctrl/Cmd + S | Save |
| Ctrl/Cmd + Z | Undo |
| Ctrl/Cmd + Shift + Z | Redo |
| Space | Play / pause |
| V | Select tool |
| G | Move tool |
| R | Rotate tool |
| B | Brush |
| E | Eraser |
| Delete | Delete selection |
| Ctrl/Cmd + D | Duplicate |
| + / - | Zoom |
| F | Fit canvas |
| Left / Right | Previous / next frame |

Shortcuts must not trigger while typing in text fields.

---

# 10. Export Pipeline

## 10.1 Shared render pipeline

All export formats must use a shared frame renderer:

```text
Export Request
    ↓
Validate Project and Range
    ↓
For each output frame:
    Evaluate Animation
    Resolve Bone Pose
    Resolve Mesh Deformation
    Resolve Frame Exposure
    Render Scene to Offscreen Surface
    Read / Encode Frame
    ↓
Encode Target Format
    ↓
Package / Download
```

## 10.2 PNG sequence

Options:
- Start and end frame.
- Scale.
- Transparent or solid background.
- File naming pattern.
- ZIP packaging.

## 10.3 Spritesheet

Options:
- Maximum columns.
- Maximum sheet dimensions.
- Padding.
- Extrusion / edge padding if needed.
- Transparent background.
- Frame ordering.
- Metadata JSON.

Metadata should include frame rectangles, frame index, duration, and canvas/origin information where relevant.

## 10.4 GIF

Options:
- FPS or frame delay.
- Loop count.
- Palette quality.
- Scale.
- Background/transparency behavior.

GIF has palette and transparency limitations. Explain quality trade-offs in the UI.

## 10.5 WebM

Prefer WebCodecs when supported and a compatible encoder is available. Provide MediaRecorder fallback where practical. Feature-detect browser support and show a clear error or alternative when unavailable.

Options:
- FPS.
- Resolution scale.
- Bitrate/quality.
- Background.
- Loop is a playback property, not necessarily encoded into the video.

Do not promise identical codec support in every browser. Test the target browser matrix.

---

# 11. Folder Structure

Recommended feature-oriented structure:

```text
2d-animation-rigging-studio/
├── public/
│   ├── icons/
│   └── samples/
│
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   ├── DATA_MODEL.md
│   ├── UI_UX.md
│   ├── IMPLEMENTATION_PLAN.md
│   ├── EXPORT_SPEC.md
│   └── ADR/
│
├── src/
│   ├── app/
│   │   ├── App.tsx
│   │   ├── routes.tsx
│   │   └── providers/
│   │
│   ├── components/
│   │   ├── ui/
│   │   ├── dialogs/
│   │   └── shared/
│   │
│   ├── features/
│   │   ├── project/
│   │   │   ├── components/
│   │   │   ├── hooks/
│   │   │   ├── services/
│   │   │   └── schemas/
│   │   ├── artwork/
│   │   ├── assets/
│   │   ├── rigging/
│   │   ├── animation/
│   │   ├── timeline/
│   │   ├── drawing/
│   │   ├── preview/
│   │   └── export/
│   │
│   ├── engine/
│   │   ├── core/
│   │   │   ├── math/
│   │   │   ├── transforms/
│   │   │   └── events/
│   │   ├── scene/
│   │   ├── renderer-pixi/
│   │   ├── rigging/
│   │   │   ├── bones/
│   │   │   ├── constraints/
│   │   │   ├── ik/
│   │   │   └── skinning/
│   │   ├── animation/
│   │   │   ├── evaluator/
│   │   │   ├── interpolation/
│   │   │   └── playback/
│   │   ├── drawing/
│   │   └── export/
│   │
│   ├── stores/
│   ├── db/
│   │   ├── database.ts
│   │   ├── migrations/
│   │   └── repositories/
│   │
│   ├── workers/
│   │   ├── export.worker.ts
│   │   ├── gif.worker.ts
│   │   └── image.worker.ts
│   │
│   ├── hooks/
│   ├── lib/
│   ├── types/
│   ├── utils/
│   └── styles/
│
├── tests/
│   ├── unit/
│   ├── integration/
│   └── e2e/
│
├── AGENTS.md
├── RULES.md
├── README.md
├── package.json
├── tsconfig.json
├── vite.config.ts
└── .env.example
```

## 11.1 Dependency direction

- `features` may use `engine`, `db`, `stores`, and shared components.
- `engine/core` must not import React or PixiJS.
- `engine/animation` must not depend on UI components.
- `renderer-pixi` adapts domain/render data to PixiJS.
- `db` persists domain data and binary blobs.
- `export` consumes the domain model and renderer abstraction.
- Shared UI components must not contain project-specific animation logic.

---

# 12. State Management

Use Zustand, but separate stores by responsibility.

Suggested stores:
- `useProjectStore`: active project metadata and document operations.
- `useEditorStore`: active workspace, tool, selection, panels.
- `useTimelineStore`: playhead, zoom, selected tracks, playback state.
- `useRiggingStore`: temporary rig editing state.
- `useHistoryStore`: undo/redo command stack.
- `useExportStore`: export job progress and settings.

Do not put large image blobs or PixiJS objects into Zustand. Keep binary assets in IndexedDB and runtime renderer instances in engine services.

## 12.1 Undo/redo

Use command-based history for meaningful document mutations:
- Add/delete layer.
- Transform layer.
- Change pivot.
- Add/delete bone.
- Reparent bone.
- Add/delete keyframe.
- Modify frame exposure.
- Paint stroke.
- Change mesh weights.

Commands should support `execute` and `undo`, with stable IDs. Group continuous pointer movements into one logical command rather than storing every mouse-move event.

---

# 13. Performance and Reliability

## 13.1 Performance requirements

Initial targets, to be validated through profiling:
- Smooth editing for a modest character scene.
- Responsive selection and transform handles.
- Timeline scrubbing without unnecessary full UI rerenders.
- Autosave that does not block the canvas.
- Export that does not freeze the interface.
- Large exports processed in chunks or workers where possible.

## 13.2 Memory management

- Reuse textures.
- Destroy unused PixiJS resources.
- Revoke temporary object URLs.
- Close ImageBitmap resources when no longer needed.
- Avoid duplicating full-size image data unnecessarily.
- Release export buffers after download.
- Show warnings for very large image dimensions and frame counts.

## 13.3 Reliability

- Validate imported project files.
- Keep source assets unchanged.
- Autosave after meaningful document changes with debounce.
- Store recovery snapshots.
- Handle quota errors from IndexedDB.
- Handle unsupported export codecs.
- Never silently discard unsaved changes.

## 13.4 Browser target

Start with current desktop versions of Chromium-based browsers. Validate Firefox and Safari separately, especially for WebCodecs, file APIs, and rendering behavior. The editor should detect missing capabilities and provide alternatives where possible.

---

# 14. Security and Privacy

- No account required.
- No project upload to a remote server.
- Imported project archives are untrusted input.
- Validate archive paths to prevent path traversal.
- Limit file size and image dimensions.
- Validate MIME type and actual decodability.
- Avoid executing imported scripts or HTML.
- Use a restrictive Content Security Policy where practical.
- Do not load remote assets automatically.
- Clearly communicate local storage limitations and provide project archive export.

---

# 15. Testing Strategy

## 15.1 Unit tests

Test:
- Vector and matrix operations.
- Parent-child transform propagation.
- Bone hierarchy validation.
- IK solver edge cases.
- Keyframe interpolation.
- Frame exposure resolution.
- Animation time-to-frame conversion.
- Project schema validation.
- Project version migration.
- Spritesheet packing geometry.

## 15.2 Integration tests

Test:
- Import image → create layer → save → reload.
- Create bones → attach sprite → pose.
- Create keyframes → evaluate pose.
- Add frame track → onion skin.
- Mixed rig + frame track playback.
- Export PNG sequence from a known sample project.

## 15.3 End-to-end tests

Use Playwright for:
- Create project.
- Import sample character.
- Create and attach bones.
- Animate a limb.
- Add a frame drawing.
- Preview.
- Export output.
- Reload saved project.

## 15.4 Golden tests

Maintain a small deterministic sample project and expected output frames. Compare rendered images with tolerance rather than exact byte equality, since GPU rendering can vary between environments.

---

# 16. Implementation Roadmap

Implement in milestones. Each milestone must end with a working application and tests.

## Phase 0 — Foundation

- Initialize Vite + React + TypeScript.
- Configure Tailwind and UI primitives.
- Add ESLint, Prettier, Vitest, Playwright.
- Establish folder structure and import aliases.
- Add project documentation and architectural decisions.
- Create application shell and dark theme.

**Acceptance:** app starts, tests run, lint passes, workspace shell renders.

## Phase 1 — Canvas and Artwork

- Integrate PixiJS stage.
- Implement viewport zoom and pan.
- Add image import.
- Add layer list and visibility/lock.
- Add selection, move, rotate, scale.
- Add pivot editing.
- Add rectangular crop and polygon mask.
- Add basic brush and eraser.
- Add undo/redo commands.

**Acceptance:** user can import a character, split visible body parts, arrange layers, edit pivots, and save artwork state.

## Phase 2 — Project Persistence

- Create Dexie schema.
- Store project metadata and binary assets.
- Implement save/load.
- Implement autosave and recovery snapshots.
- Implement `.animproj` archive export/import.
- Add schema version and validation.

**Acceptance:** project survives browser refresh and can be moved to another browser/device using an archive.

## Phase 3 — Sprite Rigging

- Implement renderer-independent bone model.
- Implement hierarchy and transform propagation.
- Add bone creation and editing UI.
- Attach sprite layers to bones.
- Add pose/test mode.
- Add rotation limits.
- Add rig validation.

**Acceptance:** user can create a simple character skeleton and move limbs while attached sprites follow correctly.

## Phase 4 — Animation Core and Timeline

- Implement clip model.
- Implement keyframe channels.
- Implement interpolation.
- Build timeline ruler and tracks.
- Add keyframe editing.
- Add playback and scrubbing.
- Add loop and FPS handling.
- Add command history for keyframes.

**Acceptance:** user can animate a rig, preview the clip, save, reload, and get consistent playback.

## Phase 5 — Frame-by-Frame and Hybrid Animation

- Add frame track and exposures.
- Add frame drawing canvas.
- Add brush and eraser controls.
- Add duplicate/delete/import frame.
- Add onion skin.
- Combine frame tracks with rig tracks.
- Ensure playback evaluator resolves both methods.

**Acceptance:** one clip can contain bone animation and frame-by-frame content at the same time.

## Phase 6 — Mesh Rigging and IK

- Implement mesh data model.
- Add mesh creation/editing.
- Add triangulation or controlled manual topology.
- Add bone weights and normalization.
- Implement linear blend skinning.
- Add two-bone IK.
- Add IK target handles and pole direction.
- Add mesh diagnostics.

**Acceptance:** a selected deformable part bends with bones and IK can pose a simple arm or leg reliably.

## Phase 7 — Export

- Build deterministic offscreen frame renderer.
- Add PNG sequence export.
- Add spritesheet packer and metadata.
- Add GIF encoder.
- Add WebM encoder and fallback.
- Add export range, scale, background, and progress.
- Add cancellation and cleanup.

**Acceptance:** all formats export from the same sample clip and match preview timing and frame order.

## Phase 8 — Polish and Release

- Add motion presets.
- Improve shortcuts and panel resizing.
- Add empty states and contextual help.
- Profile memory and rendering.
- Test large project recovery.
- Validate browser compatibility.
- Add sample project and user guide.
- Prepare production build.

**Acceptance:** complete personal-use workflow is stable and documented.

---

# 17. Definition of Done

A feature is complete only when:
1. Its expected behavior is documented.
2. It has appropriate unit or integration tests.
3. It works with the sample project.
4. It handles invalid input and failure states.
5. It does not break save/load.
6. It does not leak renderer resources.
7. It has usable empty, loading, and error states.
8. It passes lint, typecheck, and test suite.

A milestone is not complete merely because the UI is visible. The underlying operation must work and persist correctly.

---

# 18. AGENTS.md

```md
# AGENTS.md

## Project Mission
Build a reliable, local-first 2D animation editor that combines sprite rigging,
mesh deformation, and frame-by-frame animation.

## Primary Objectives
- Keep the application usable for a solo creator.
- Prioritize a stable editing workflow over feature count.
- Preserve project data and source assets.
- Keep the animation engine deterministic.
- Make the project format portable and versioned.

## Agent Roles

### 1. Product / Architecture Agent
- Maintain PRD, architecture, and implementation milestones.
- Review scope and prevent unnecessary complexity.
- Record important decisions in docs/ADR.
- Ensure features follow the product principles.

### 2. Frontend Agent
- Build React workspaces, panels, dialogs, and inspectors.
- Use accessible controls and consistent design tokens.
- Keep UI state separate from document data.
- Avoid putting animation engine logic inside components.

### 3. Rendering Agent
- Own PixiJS integration and scene lifecycle.
- Implement viewport, sprites, overlays, and rendering adapters.
- Clean up textures and display objects.
- Never make PixiJS objects part of serialized project data.

### 4. Animation Engine Agent
- Own transforms, bones, hierarchy, constraints, IK, interpolation,
  frame evaluation, and deterministic playback.
- Keep core logic independent of React and PixiJS.
- Add unit tests for mathematical edge cases.

### 5. Artwork / Drawing Agent
- Own image import, cropping, masks, brush, eraser, and frame drawing.
- Preserve original source assets.
- Keep drawing operations undoable.

### 6. Persistence Agent
- Own Dexie schema, repositories, migrations, autosave, recovery,
  and project archives.
- Validate all imported data.
- Never silently discard project data.

### 7. Export Agent
- Own PNG sequence, spritesheet, GIF, and WebM pipelines.
- Reuse the same animation evaluator as preview.
- Use workers for expensive encoding when appropriate.
- Report unsupported browser capabilities clearly.

### 8. QA Agent
- Maintain unit, integration, E2E, and golden tests.
- Verify complete workflows, not only isolated UI.
- Test save/load and export regressions.

## Working Protocol
1. Read AGENTS.md, RULES.md, and relevant docs before changing code.
2. Identify the owning module and dependencies.
3. Propose a small implementation plan.
4. Implement the smallest complete vertical slice.
5. Add or update tests.
6. Run typecheck, lint, and relevant tests.
7. Update documentation and report limitations.

## Multi-Agent Boundaries
- Do not let multiple agents edit the same core files concurrently.
- Assign one owner to shared types and schema changes.
- Coordinate interface changes before implementation.
- Do not create duplicate utilities for the same responsibility.
- Review all cross-module contracts before merging.

## Required Final Report
- Summary of changes.
- Files/modules changed.
- Tests and commands executed.
- Known limitations.
- Follow-up work.
```

---

# 19. RULES.md

```md
# RULES.md

## 1. General Engineering
- Use TypeScript strict mode.
- Avoid `any`; use `unknown` and validation where appropriate.
- Prefer small, focused modules.
- Avoid unnecessary dependencies.
- Do not introduce abstractions without a clear use case.
- Keep functions deterministic where practical.
- Use stable IDs for document entities.

## 2. Architecture
- Domain models must not depend on React or PixiJS.
- Core animation logic must be renderer-independent.
- React components must not own persistent animation data.
- PixiJS runtime objects must never be serialized.
- Persistence must use repository/service boundaries.
- Export must use the shared animation evaluator.

## 3. Data and Persistence
- Validate imported project files with schemas.
- Version the project format.
- Write explicit migrations for schema changes.
- Store binary assets as Blob records, not base64 in JSON.
- Preserve original imported assets.
- Use transactions for related database writes.
- Never silently overwrite or discard user work.
- Handle IndexedDB quota and transaction failures.

## 4. Animation
- Store time canonically as integer frame indices.
- Store angles internally in radians.
- Document transform composition order.
- Keep local and world transforms distinct.
- Do not mutate source keyframes during IK solving.
- Clamp invalid or unreachable IK targets safely.
- Preview and export must evaluate identical animation data.
- Define behavior for missing tracks and out-of-range frames.

## 5. Rendering
- Keep PixiJS objects in renderer services.
- Clean up textures, listeners, and display objects.
- Do not create a new texture on every render tick.
- Separate screen coordinates from project coordinates.
- Keep selection overlays out of final exports unless requested.
- Do not use the display list as the source of truth.

## 6. UI/UX
- Use consistent spacing, typography, and color tokens.
- Support keyboard shortcuts.
- Do not trigger shortcuts while typing in inputs.
- Provide tooltips for non-obvious tools.
- Provide loading, empty, success, and error states.
- Avoid blocking the main thread for long exports.
- Preserve selection and scroll context where reasonable.

## 7. Undo / Redo
- All meaningful document edits must be undoable.
- Group pointer gestures into logical commands.
- Undo must restore the exact prior document state.
- Do not store transient hover or playback state in document history.

## 8. Performance
- Profile before optimizing.
- Avoid unnecessary React rerenders during playback.
- Avoid repeated large image copies.
- Use workers for expensive encoding or processing when useful.
- Release temporary buffers and object URLs.

## 9. Testing
- Add tests for bug fixes.
- Test transform hierarchy and interpolation edge cases.
- Test save/load round trips.
- Test archive validation.
- Test mixed rig and frame animation.
- Test export frame ordering and dimensions.
- Run typecheck, lint, and tests before completing a milestone.

## 10. Code Quality
- Use descriptive names.
- Keep files focused.
- Avoid circular dependencies.
- Avoid hidden global mutable state.
- Document non-obvious math.
- Do not suppress TypeScript or lint errors without explanation.
- Update docs when public data contracts change.

## 11. Scope Control
- Do not implement AI segmentation before manual artwork workflows work.
- Do not implement advanced painting features in the basic drawing milestone.
- Do not add cloud services without an explicit product requirement.
- Do not begin mesh rigging before sprite rigging and animation evaluation are stable.
```

---

# 20. Documentation Set

Maintain these documents in `docs/`:

| Document | Purpose |
|---|---|
| `PRD.md` | Product goals, users, scope, requirements |
| `ARCHITECTURE.md` | Module boundaries and data flow |
| `DATA_MODEL.md` | Project, asset, rig, and animation schemas |
| `UI_UX.md` | Workspace and interaction specifications |
| `IMPLEMENTATION_PLAN.md` | Milestones and acceptance criteria |
| `EXPORT_SPEC.md` | Export formats and encoding behavior |
| `TESTING.md` | Test strategy and sample projects |
| `PERFORMANCE.md` | Profiling targets and resource lifecycle |
| `AGENTS.md` | Agent roles and collaboration protocol |
| `RULES.md` | Mandatory engineering rules |
| `README.md` | Setup, scripts, usage, and project overview |
| `docs/ADR/` | Architecture decision records |

---

# 21. Recommended Development Order

Do not build all panels and all features at once. Use vertical slices:

1. Create project → import image → render image.
2. Select image → move/rotate → save/reload.
3. Crop body part → layer ordering → pivot.
4. Create bone → attach sprite → pose.
5. Create clip → add keyframe → playback.
6. Add frame track → draw/import frame → onion skin.
7. Combine bone and frame tracks.
8. Add mesh and IK.
9. Export PNG sequence and spritesheet.
10. Add GIF and WebM.
11. Polish, profile, and release.

This order reduces risk because every stage builds on a working foundation.

# 22. Key Technical Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Holes after slicing a flattened character | Patch/underpainting layer and manual masking |
| Incorrect pivot causing awkward rotation | Visible pivot tool and per-layer pivot editing |
| Transform hierarchy bugs | Renderer-independent math tests |
| Preview differs from export | Shared deterministic evaluator |
| Mesh deformation complexity | Defer mesh to P1 after sprite rig works |
| IK instability | Start with tested two-bone solver |
| Browser codec differences | Capability detection and fallback |
| Large project memory use | Blob storage, resource cleanup, worker encoding |
| IndexedDB data loss/quota | Autosave snapshots and portable archive export |
| Timeline complexity | Separate track types and incremental UX |

# 23. Final Product Acceptance Scenario

A release candidate should support this end-to-end scenario:

1. User creates a 1024×1024 project at 24 FPS.
2. User imports a character PNG.
3. User creates separate head, torso, arm, and leg layers.
4. User adjusts pivots and z-order.
5. User creates a bone hierarchy and attaches the sprite layers.
6. User creates an `Idle` clip and animates breathing/head movement.
7. User creates a `Walk` clip with bone keyframes.
8. User adds a frame track for facial expressions.
9. User previews both clips with correct timing.
10. User saves, closes, and reopens the project.
11. User exports a transparent PNG sequence, spritesheet, GIF, and WebM.
12. Exported output matches the editor preview in frame order, dimensions, and timing within the expected codec limitations.

**The project is ready for personal use when this scenario works reliably.**

---

# 24. Final Recommendation

Build the first usable release around **sprite rigging + keyframe animation + basic frame-by-frame drawing**. Treat mesh deformation and IK as the next major engine milestone, but define their data contracts early enough that the project format does not need a disruptive redesign.

The most important engineering decision is to keep the **domain model and animation evaluator independent from PixiJS and React**. That separation will make the editor easier to test, save, export, and extend.
