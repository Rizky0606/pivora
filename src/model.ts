// Domain model + deterministic animation evaluator for the rigging studio.
//
// Model: Bone -> Slot -> Attachment, where an attachment is either a single
// sprite (cut-out image part) or a frame sequence (frame-by-frame images
// with per-frame exposure durations). Rest pose lives on the bones;
// animated pose lives in clip keyframes and never writes back to rest.
//
// Export time is canonical integer frames. Playback preview may sample bone
// poses between frames; frame-based exposures and exports remain discrete.

export type Interp = "linear" | "easeInOut" | "smooth" | "step";

export interface Asset {
  id: string;
  name: string;
  kind: "blob" | "procedural";
  blobKey?: string;
  proceduralId?: string;
  width: number;
  height: number;
  mime?: string;
  /** Present when this image was sliced from a whole artwork source. */
  slice?: SliceMeta;
}

/** Body-part role chosen while slicing a whole image (MVP-1). */
export type PartRole =
  | "kepala"
  | "badan"
  | "lenganAtasKanan"
  | "lenganBawahKanan"
  | "tanganKanan"
  | "tanganKepalanKanan"
  | "lenganAtasKiri"
  | "lenganBawahKiri"
  | "tanganKiri"
  | "tanganKepalanKiri"
  | "kakiKanan"
  | "kakiKiri"
  | "wajah"
  // Tampak samping (profil menghadap kanan; dekat = sisi ke penonton,
  // jauh = sisi seberang, digambar lebih gelap/di belakang).
  | "lenganAtasDekat"
  | "lenganBawahDekat"
  | "tanganDekat"
  | "tanganKepalanDekat"
  | "lenganAtasJauh"
  | "lenganBawahJauh"
  | "tanganJauh"
  | "tanganKepalanJauh"
  | "pahaDekat"
  | "betisDekat"
  | "kakiDekat"
  | "pahaJauh"
  | "betisJauh"
  | "kakiJauh"
  | "lainnya";

export interface SliceRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * How a part image was cut from its source, in source-image pixels. The
 * source asset itself is never modified; `rect`/`polygon` plus the source
 * placement reproduce the part's original registration. `canvasOffset`
 * records where the original rect sits inside the current part canvas
 * (it grows when the user expands the canvas to paint a patch).
 */
export interface SliceMeta {
  sourceId: string;
  kind: "kotak" | "polygon";
  rect: SliceRect;
  polygon?: { x: number; y: number }[];
  canvasOffsetX: number;
  canvasOffsetY: number;
}

/** A whole image imported for slicing, with its placement on the stage. */
export interface ArtworkSource {
  id: string;
  assetId: string;
  name: string;
  /** Stage coordinates of the source image's top-left corner. */
  x: number;
  y: number;
  /** Stage pixels per source pixel. */
  scale: number;
}

export interface SeqFrame {
  id: string;
  assetId: string;
  duration: number; // exposure in frames (1 = on 1s, 2 = on 2s, large = hold)
}

export type Attachment =
  | { kind: "sprite"; assetId: string }
  | { kind: "sequence"; frames: SeqFrame[]; loop: boolean };

export interface Slot {
  id: string;
  name: string;
  boneId: string | null; // null = standalone (e.g. full frame-by-frame character)
  visible: boolean;
  locked: boolean;
  z: number;
  x: number;
  y: number;
  rotation: number; // degrees, local to bone (or canvas when standalone)
  scaleX: number;
  scaleY: number;
  opacity: number;
  pivotX: number; // 0..1 across the image width
  pivotY: number; // 0..1 across the image height
  attachment: Attachment;
  /** Body-part role when this slot was sliced from a whole image. */
  partRole?: PartRole;
  /** Artwork source this slot was sliced from, if any. */
  sourceId?: string;
}

export interface Bone {
  id: string;
  name: string;
  parentId: string | null;
  restX: number; // local to parent bone (canvas coords for a root bone)
  restY: number;
  restRotation: number; // degrees
  length: number; // display length of the bone overlay
  /**
   * Preset roles this bone serves. A bone may serve both views (for
   * example a front "Kaki kanan" also acting as side "Paha dekat" after
   * one-click rig completion), so preset matching does not depend only
   * on the editable bone name.
   */
  presetRoles?: BoneRole[];
}

export interface Keyframe {
  id: string;
  frame: number;
  x: number;
  y: number;
  rotation: number;
  interp: Interp; // interpolation of the segment starting at this key
}

export interface BoneTrack {
  boneId: string;
  keys: Keyframe[];
}

export interface BeatMarker {
  id: string;
  frame: number;
  label: string;
}

export interface Clip {
  id: string;
  name: string;
  duration: number; // frames
  loop: boolean;
  tracks: BoneTrack[];
  markers: BeatMarker[];
  /**
   * Optional per-clip replacement exposures for a sequence slot, keyed by
   * slot id. Lets one frame-by-frame slot (e.g. the sample face) show a
   * different expression timing in each clip; slots without an override
   * use their attachment frames in every clip.
   */
  sequenceOverrides?: Record<string, SeqFrame[]>;
  /**
   * Timed attachment swaps for sprite slots, keyed by slot id: at each
   * listed frame the slot's image changes (e.g. open hand -> fist at the
   * punch beat) without touching the slot's bone/pivot. The last swap at
   * or before the frame wins; before the first swap the slot's own
   * attachment shows.
   */
  attachmentSwaps?: Record<string, AttachmentSwap[]>;
}

export interface AttachmentSwap {
  frame: number;
  assetId: string;
}

export interface ProjectDoc {
  schemaVersion: 1;
  name: string;
  width: number;
  height: number;
  fps: number;
  background: string | null; // null = transparent
  assets: Asset[];
  bones: Bone[];
  slots: Slot[];
  clips: Clip[];
  activeClipId: string;
  /** Whole images imported for in-app slicing (MVP-1); absent in old docs. */
  artworkSources?: ArtworkSource[];
  /**
   * Mirror the whole stage horizontally (facing right <-> left). Applied
   * in drawScene, so preview and export flip identically and the rig,
   * keyframes and draw order are untouched.
   */
  flipX?: boolean;
  /** Base facing of the character artwork, before flipX. */
  facing?: "depan" | "kanan";
  /** Built-in sample artwork version, for one-time sample upgrades. */
  sampleVersion?: number;
}

export const CANVAS_PRESETS = [
  { label: "1920 × 1080 (YouTube)", width: 1920, height: 1080 },
  { label: "1080 × 1920 (Vertikal)", width: 1080, height: 1920 },
  { label: "1024 × 1024 (Persegi)", width: 1024, height: 1024 },
] as const;

let uidCounter = 0;
export function uid(prefix: string): string {
  uidCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${uidCounter.toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

export function activeClip(doc: ProjectDoc): Clip {
  const clip = doc.clips.find((c) => c.id === doc.activeClipId) ?? doc.clips[0];
  if (!clip) throw new Error("Dokumen tidak punya clip.");
  return clip;
}

export function cloneDoc(doc: ProjectDoc): ProjectDoc {
  return JSON.parse(JSON.stringify(doc)) as ProjectDoc;
}

// ---------------------------------------------------------------------------
// Evaluator
// ---------------------------------------------------------------------------

export interface LocalPose {
  x: number;
  y: number;
  rotation: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function monotoneTangent(
  segmentSlope: number,
  adjacentSlope: number,
  span: number,
  distance: number,
): number {
  if (distance <= 0 || segmentSlope * adjacentSlope <= 0) return 0;
  const firstWeight = 2 * span + distance;
  const secondWeight = span + 2 * distance;
  return (firstWeight + secondWeight)
    / (firstWeight / adjacentSlope + secondWeight / segmentSlope);
}

function interpolateValue(
  a: number,
  b: number,
  t: number,
  interp: Interp,
  span: number,
  previous?: number,
  previousDistance = 0,
  next?: number,
  nextDistance = 0,
): number {
  if (interp === "step") return a;
  if (interp === "linear") return lerp(a, b, t);
  if (interp === "easeInOut") return lerp(a, b, t * t * (3 - 2 * t));
  if (span <= 0) return a;

  const slope = (b - a) / span;
  const startTangent = previous === undefined
    ? 0
    : monotoneTangent(
        slope,
        (a - previous) / previousDistance,
        span,
        previousDistance,
      );
  const endTangent = next === undefined
    ? 0
    : monotoneTangent(
        slope,
        (next - b) / nextDistance,
        span,
        nextDistance,
      );
  const t2 = t * t;
  const t3 = t2 * t;
  const value = (2 * t3 - 3 * t2 + 1) * a
    + (t3 - 2 * t2 + t) * span * startTangent
    + (-2 * t3 + 3 * t2) * b
    + (t3 - t2) * span * endTangent;
  return Math.min(Math.max(value, Math.min(a, b)), Math.max(a, b));
}

function interpolatePose(
  a: Keyframe,
  b: Keyframe,
  t: number,
  span: number,
  previous?: Keyframe,
  previousDistance = 0,
  next?: Keyframe,
  nextDistance = 0,
): LocalPose {
  return {
    x: interpolateValue(a.x, b.x, t, a.interp, span, previous?.x, previousDistance, next?.x, nextDistance),
    y: interpolateValue(a.y, b.y, t, a.interp, span, previous?.y, previousDistance, next?.y, nextDistance),
    rotation: interpolateValue(a.rotation, b.rotation, t, a.interp, span, previous?.rotation, previousDistance, next?.rotation, nextDistance),
  };
}

/** Local pose of a bone at a frame: keyframed value, else rest pose. */
export function boneLocalAt(
  _doc: ProjectDoc,
  clip: Clip,
  bone: Bone,
  frame: number,
): LocalPose {
  return boneLocalAtTrack(clip, bone, frame, clip.tracks.find((track) => track.boneId === bone.id));
}

function boneLocalAtTrack(clip: Clip, bone: Bone, frame: number, track: BoneTrack | undefined): LocalPose {
  let keys = track?.keys ?? [];
  for (let i = 1; i < keys.length; i += 1) {
    if ((keys[i - 1] as Keyframe).frame > (keys[i] as Keyframe).frame) {
      keys = [...keys].sort((a, b) => a.frame - b.frame);
      break;
    }
  }
  if (keys.length === 0) {
    return { x: bone.restX, y: bone.restY, rotation: bone.restRotation };
  }
  const first = keys[0] as Keyframe;
  const last = keys[keys.length - 1] as Keyframe;
  if (keys.length === 1 || frame === first.frame) {
    return { x: first.x, y: first.y, rotation: first.rotation };
  }
  if (frame < first.frame || frame > last.frame) {
    if (!clip.loop) {
      const key = frame < first.frame ? first : last;
      return { x: key.x, y: key.y, rotation: key.rotation };
    }
    const span = clip.duration - last.frame + first.frame;
    const wrappedFrame = frame < first.frame ? frame + clip.duration : frame;
    const previous = keys.length > 2 ? keys[keys.length - 2] : first;
    const next = keys.length > 2 ? keys[1] : last;
    const previousDistance = keys.length > 2
      ? last.frame - (previous as Keyframe).frame
      : clip.duration + last.frame - first.frame;
    const nextDistance = keys.length > 2
      ? (next as Keyframe).frame - first.frame
      : clip.duration + last.frame - first.frame;
    return interpolatePose(
      last,
      first,
      span > 0 ? Math.min(1, Math.max(0, (wrappedFrame - last.frame) / span)) : 0,
      span,
      previous,
      previousDistance,
      next,
      nextDistance,
    );
  }
  for (let i = 0; i < keys.length - 1; i += 1) {
    const a = keys[i] as Keyframe;
    const b = keys[i + 1] as Keyframe;
    if (frame >= a.frame && frame < b.frame) {
      const span = b.frame - a.frame;
      const previous = i > 0
        ? keys[i - 1]
        : clip.loop ? last : undefined;
      const next = i + 2 < keys.length
        ? keys[i + 2]
        : clip.loop ? first : undefined;
      const loopSpan = clip.duration - last.frame + first.frame;
      return interpolatePose(
        a,
        b,
        (frame - a.frame) / span,
        span,
        previous,
        i > 0 ? a.frame - (previous as Keyframe).frame : loopSpan,
        next,
        i + 2 < keys.length ? (next as Keyframe).frame - b.frame : loopSpan,
      );
    }
  }
  return { x: last.x, y: last.y, rotation: last.rotation };
}

export interface WorldPose {
  x: number;
  y: number;
  rotation: number;
}

export function rotatePoint(x: number, y: number, deg: number): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

/** World pose of every bone at a frame, propagated through the hierarchy. */
export function boneWorldPoses(
  doc: ProjectDoc,
  clip: Clip,
  frame: number,
): Map<string, WorldPose> {
  const byId = new Map(doc.bones.map((b) => [b.id, b]));
  const trackByBoneId = new Map<string, BoneTrack>();
  for (const track of clip.tracks) {
    if (!trackByBoneId.has(track.boneId)) trackByBoneId.set(track.boneId, track);
  }
  const result = new Map<string, WorldPose>();
  const visiting = new Set<string>();

  const resolve = (bone: Bone): WorldPose => {
    const cached = result.get(bone.id);
    if (cached) return cached;
    if (visiting.has(bone.id)) {
      // Hierarchy cycle guard: treat as root rather than recursing forever.
      const local = boneLocalAtTrack(clip, bone, frame, trackByBoneId.get(bone.id));
      const pose = { x: local.x, y: local.y, rotation: local.rotation };
      result.set(bone.id, pose);
      return pose;
    }
    visiting.add(bone.id);
    const local = boneLocalAtTrack(clip, bone, frame, trackByBoneId.get(bone.id));
    const parent = bone.parentId ? byId.get(bone.parentId) : undefined;
    let pose: WorldPose;
    if (!parent) {
      pose = { x: local.x, y: local.y, rotation: local.rotation };
    } else {
      const parentPose = resolve(parent);
      const offset = rotatePoint(local.x, local.y, parentPose.rotation);
      pose = {
        x: parentPose.x + offset.x,
        y: parentPose.y + offset.y,
        rotation: parentPose.rotation + local.rotation,
      };
    }
    visiting.delete(bone.id);
    result.set(bone.id, pose);
    return pose;
  };

  for (const bone of doc.bones) resolve(bone);
  return result;
}

export interface SequenceHit {
  index: number;
  assetId: string;
  startFrame: number;
  duration: number;
}

/** Which exposure of a frame sequence is showing at a timeline frame. */
export function sequenceAt(
  frames: SeqFrame[],
  frame: number,
  loop: boolean,
): SequenceHit | null {
  if (frames.length === 0) return null;
  const total = frames.reduce((sum, f) => sum + Math.max(1, f.duration), 0);
  let t = frame;
  if (loop) {
    t = ((frame % total) + total) % total;
  } else {
    t = Math.min(frame, total - 1);
  }
  let cursor = 0;
  for (let i = 0; i < frames.length; i += 1) {
    const f = frames[i] as SeqFrame;
    const dur = Math.max(1, f.duration);
    if (t >= cursor && t < cursor + dur) {
      return { index: i, assetId: f.assetId, startFrame: cursor, duration: dur };
    }
    cursor += dur;
  }
  const last = frames[frames.length - 1] as SeqFrame;
  return {
    index: frames.length - 1,
    assetId: last.assetId,
    startFrame: total - Math.max(1, last.duration),
    duration: Math.max(1, last.duration),
  };
}

export interface DrawItem {
  slot: Slot;
  asset: Asset;
  x: number;
  y: number;
  rotation: number;
  sequenceIndex: number | null;
  /** Exposures actually in effect for this clip (override or attachment). */
  sequenceFrames: SeqFrame[] | null;
}

/** Exposures in effect for a slot in a clip, or null for sprite slots. */
export function effectiveSequenceFrames(clip: Clip, slot: Slot): SeqFrame[] | null {
  if (slot.attachment.kind !== "sequence") return null;
  return clip.sequenceOverrides?.[slot.id] ?? slot.attachment.frames;
}

/** Sprite asset in effect at a frame, after timed attachment swaps. */
export function effectiveSpriteAssetId(
  clip: Clip,
  slot: Slot,
  frame: number,
): string | null {
  if (slot.attachment.kind !== "sprite") return null;
  const swaps = clip.attachmentSwaps?.[slot.id];
  if (!swaps || swaps.length === 0) return slot.attachment.assetId;
  let current = slot.attachment.assetId;
  for (const swap of [...swaps].sort((a, b) => a.frame - b.frame)) {
    if (swap.frame <= frame) current = swap.assetId;
  }
  return current;
}

/** Resolve a slot's world transform (pivot point position + rotation). */
export function slotWorld(
  slot: Slot,
  bonePoses: Map<string, WorldPose>,
): WorldPose {
  if (!slot.boneId) return { x: slot.x, y: slot.y, rotation: slot.rotation };
  const bone = bonePoses.get(slot.boneId);
  if (!bone) return { x: slot.x, y: slot.y, rotation: slot.rotation };
  const offset = rotatePoint(slot.x, slot.y, bone.rotation);
  return {
    x: bone.x + offset.x,
    y: bone.y + offset.y,
    rotation: bone.rotation + slot.rotation,
  };
}

/** The evaluated draw list for a frame, back-to-front. */
export function evaluate(doc: ProjectDoc, frame: number): DrawItem[] {
  const clip = activeClip(doc);
  const bonePoses = boneWorldPoses(doc, clip, frame);
  const assetById = new Map(doc.assets.map((a) => [a.id, a]));
  const items: DrawItem[] = [];
  const slots = [...doc.slots].sort((a, b) => a.z - b.z);
  for (const slot of slots) {
    if (!slot.visible) continue;
    let asset: Asset | undefined;
    let sequenceIndex: number | null = null;
    let sequenceFrames: SeqFrame[] | null = null;
    if (slot.attachment.kind === "sprite") {
      asset = assetById.get(effectiveSpriteAssetId(clip, slot, frame) ?? slot.attachment.assetId);
    } else {
      sequenceFrames = effectiveSequenceFrames(clip, slot) ?? slot.attachment.frames;
      const hit = sequenceAt(sequenceFrames, frame, slot.attachment.loop);
      if (!hit) continue;
      asset = assetById.get(hit.assetId);
      sequenceIndex = hit.index;
    }
    if (!asset) continue;
    const world = slotWorld(slot, bonePoses);
    items.push({
      slot,
      asset,
      x: world.x,
      y: world.y,
      rotation: world.rotation,
      sequenceIndex,
      sequenceFrames,
    });
  }
  return items;
}

// ---------------------------------------------------------------------------
// Rendering (shared by preview stage and export)
// ---------------------------------------------------------------------------

export type ImageSource = HTMLImageElement | HTMLCanvasElement;

export interface DrawOptions {
  onionSkin: boolean;
  onionOpacity: number;
  background: boolean;
}

function drawItem(
  ctx: CanvasRenderingContext2D,
  item: DrawItem,
  image: ImageSource,
  alphaScale: number,
): void {
  const { slot, asset } = item;
  ctx.save();
  ctx.translate(item.x, item.y);
  ctx.rotate((item.rotation * Math.PI) / 180);
  ctx.scale(slot.scaleX, slot.scaleY);
  ctx.globalAlpha = Math.min(1, Math.max(0, slot.opacity * alphaScale));
  ctx.drawImage(
    image,
    -slot.pivotX * asset.width,
    -slot.pivotY * asset.height,
    asset.width,
    asset.height,
  );
  ctx.restore();
}

export function drawScene(
  ctx: CanvasRenderingContext2D,
  doc: ProjectDoc,
  frame: number,
  images: Map<string, ImageSource>,
  options: DrawOptions,
): void {
  if (options.background && doc.background) {
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = doc.background;
    ctx.fillRect(0, 0, doc.width, doc.height);
    ctx.restore();
  }
  const assetById = new Map(doc.assets.map((a) => [a.id, a]));
  const items = evaluate(doc, frame);
  if (doc.flipX) {
    // Mirror around the stage centre: facing right becomes facing left.
    // Draw order is unchanged, so near limbs stay in front of far limbs.
    ctx.save();
    ctx.translate(doc.width, 0);
    ctx.scale(-1, 1);
  }
  for (const item of items) {
    if (
      options.onionSkin &&
      item.slot.attachment.kind === "sequence" &&
      item.sequenceIndex !== null &&
      item.sequenceFrames
    ) {
      const frames = item.sequenceFrames;
      const idx = item.sequenceIndex;
      const prev = frames[idx - 1] ?? (item.slot.attachment.loop ? frames[frames.length - 1] : undefined);
      const next = frames[idx + 1] ?? (item.slot.attachment.loop ? frames[0] : undefined);
      for (const neighbor of [prev, next]) {
        if (!neighbor || neighbor.assetId === item.asset.id) continue;
        const neighborAsset = assetById.get(neighbor.assetId);
        const neighborImage = images.get(neighbor.assetId);
        if (neighborAsset && neighborImage) {
          drawItem(
            ctx,
            { ...item, asset: neighborAsset },
            neighborImage,
            options.onionOpacity,
          );
        }
      }
    }
    const image = images.get(item.asset.id);
    if (image) drawItem(ctx, item, image, 1);
  }
  if (doc.flipX) ctx.restore();
}

/** Render one export frame to an offscreen canvas through the same evaluator. */
export function renderFrameCanvas(
  doc: ProjectDoc,
  frame: number,
  images: Map<string, ImageSource>,
  scale: number,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(doc.width * scale));
  canvas.height = Math.max(1, Math.round(doc.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D tidak tersedia di browser ini.");
  ctx.scale(scale, scale);
  drawScene(ctx, doc, frame, images, {
    onionSkin: false,
    onionOpacity: 0,
    background: true,
  });
  return canvas;
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Gagal mengenkode PNG."));
    }, "image/png");
  });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ---------------------------------------------------------------------------
// Procedural sample artwork (drawn in code, no external assets)
// ---------------------------------------------------------------------------

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function capsule(
  ctx: CanvasRenderingContext2D,
  cx: number,
  top: number,
  w: number,
  h: number,
  fill: string,
  stroke: string,
): void {
  ctx.beginPath();
  const r = w / 2;
  ctx.moveTo(cx - r, top + r);
  ctx.arc(cx, top + r, r, Math.PI, 0);
  ctx.lineTo(cx + r, top + h - r);
  ctx.arc(cx, top + h - r, r, 0, Math.PI);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = stroke;
  ctx.stroke();
}

function jointCap(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fill: string,
): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

const INK = "#28243a";
const SKIN = "#f1bd91";
const SHIRT = "#5145d8";
const SHIRT_DARK = "#392fa8";
const PANTS = "#334155";
const PANTS_DARK = "#202c3b";
const SHOE = "#f27b45";
const HAIR = "#312342";
// Far-side palette uses the same jacket/trouser hues at lower luminance.
const SKIN_DARK = "#ce9368";
const SHIRT_FAR = "#3933a2";
const PANTS_FAR = "#263244";
const SHOE_FAR = "#bb5635";

export const PROCEDURAL_SIZES: Record<string, { width: number; height: number }> = {
  // Limb canvases are sized around their joint pivot: e.g. armUpper's
  // shoulder pivot sits 20px from the top and the elbow 168px below it,
  // matching the bone rest offsets, with rounded caps covering both joints.
  torso: { width: 272, height: 308 },
  head: { width: 240, height: 248 },
  armUpper: { width: 100, height: 212 },
  armFore: { width: 96, height: 176 },
  handOpen: { width: 120, height: 160 },
  handFist: { width: 120, height: 132 },
  leg: { width: 116, height: 276 },
  // Tampak samping (profil menghadap kanan). Pivots: sideTorso dada di
  // (104,40); sideHead leher di (100,215); bahu (50,20) siku (50,170);
  // siku (45,20) pergelangan (45,160); pinggul (60,20) lutut (60,185);
  // lutut (50,20) pergelangan kaki (50,185); pergelangan kaki (55,35).
  sideTorso: { width: 220, height: 290 },
  sideHead: { width: 240, height: 260 },
  sideArmUpper: { width: 100, height: 190 },
  sideArmUpperFar: { width: 100, height: 190 },
  sideArmFore: { width: 90, height: 180 },
  sideArmForeFar: { width: 90, height: 180 },
  sideHandOpen: { width: 110, height: 150 },
  sideHandOpenFar: { width: 110, height: 150 },
  sideHandFist: { width: 110, height: 126 },
  sideHandFistFar: { width: 110, height: 126 },
  sideThigh: { width: 120, height: 205 },
  sideThighFar: { width: 120, height: 205 },
  sideShin: { width: 100, height: 205 },
  sideShinFar: { width: 100, height: 205 },
  sideFoot: { width: 170, height: 90 },
  sideFootFar: { width: 170, height: 90 },
  faceSideSenyum: { width: 240, height: 260 },
  faceSideKedip: { width: 240, height: 260 },
  faceSideKaget: { width: 240, height: 260 },
  faceSideLebar: { width: 240, height: 260 },
  faceSideSemangat: { width: 240, height: 260 },
  faceSenyum: { width: 240, height: 240 },
  faceKedip: { width: 240, height: 240 },
  faceKaget: { width: 240, height: 240 },
  faceLebar: { width: 240, height: 240 },
  faceSemangat: { width: 240, height: 240 },
};


/** One finger as a thick round-capped stroke with an ink outline. */
function drawFinger(
  ctx: CanvasRenderingContext2D,
  x1: number, y1: number, x2: number, y2: number,
  width: number, skin: string,
): void {
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineWidth = width + 7;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineWidth = width;
  ctx.strokeStyle = skin;
  ctx.stroke();
  // Fingernail hint near the tip.
  ctx.beginPath();
  ctx.ellipse(x2, y2 - 4, width * 0.26, width * 0.34, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  ctx.fill();
}

/**
 * Open hand with four fingers of different lengths plus a thumb.
 * Front view: palm facing the viewer, fingers pointing down (+Y) so the
 * hand hangs naturally and points up when the forearm is raised to wave.
 * Profile: fingers grouped, thumb on the front (facing) side.
 * Wrist pivot is at (w/2, ~14% height) front, (42%, 13%) profile.
 */
function drawOpenHand(
  ctx: CanvasRenderingContext2D,
  w: number, _h: number, skin: string, profile: boolean,
): void {
  const cx = profile ? w * 0.42 : w / 2;
  // Wrist / forearm stub above the palm, centred on the pivot.
  capsule(ctx, cx, 2, 44, 44, skin, INK);
  if (profile) {
    // Fingers first (palm covers their roots), slight forward slant.
    const fingers: [number, number][] = [
      [cx - 18, 46], [cx - 2, 58], [cx + 14, 52], [cx + 28, 38],
    ];
    for (const [fx, len] of fingers) {
      drawFinger(ctx, fx, 74, fx + 9, 74 + len, 16, skin);
    }
    // Thumb on the front side.
    drawFinger(ctx, cx + 20, 58, cx + 42, 94, 17, skin);
    ctx.beginPath();
    ctx.ellipse(cx + 2, 62, 29, 36, 0.12, 0, Math.PI * 2);
    ctx.fillStyle = skin;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = INK;
    ctx.stroke();
    // Finger separations below the palm edge.
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "rgba(38,50,56,0.55)";
    for (const fx of [cx - 10, cx + 6, cx + 21]) {
      ctx.beginPath();
      ctx.moveTo(fx + 4, 92);
      ctx.lineTo(fx + 8, 116);
      ctx.stroke();
    }
    return;
  }
  const fingers: [number, number][] = [
    [cx - 31, 50], [cx - 11, 62], [cx + 10, 56], [cx + 30, 40],
  ];
  for (const [fx, len] of fingers) {
    drawFinger(ctx, fx, 76, fx + (fx - cx) * 0.12, 76 + len, 17, skin);
  }
  // Thumb on the inner side (mirrored for the other hand via scaleX).
  drawFinger(ctx, cx - 28, 62, cx - 48, 102, 18, skin);
  ctx.beginPath();
  ctx.ellipse(cx, 64, 35, 38, 0, 0, Math.PI * 2);
  ctx.fillStyle = skin;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = "rgba(38,50,56,0.55)";
  for (const fx of [cx - 21, cx, cx + 20]) {
    ctx.beginPath();
    ctx.moveTo(fx, 88);
    ctx.lineTo(fx + (fx - cx) * 0.1, 116);
    ctx.stroke();
  }
  // Palm crease.
  ctx.beginPath();
  ctx.arc(cx - 6, 58, 20, Math.PI * 0.15, Math.PI * 0.75);
  ctx.stroke();
}

/**
 * Fist with folded fingers: knuckle bumps along the bottom edge, fold
 * lines, and the thumb wrapped across the front. Same wrist pivot as
 * the open hand so swapping variants never shifts registration.
 */
function drawFist(
  ctx: CanvasRenderingContext2D,
  w: number, h: number, skin: string, profile: boolean,
): void {
  const cx = profile ? w * 0.42 : w / 2;
  capsule(ctx, cx, 2, 44, 42, skin, INK);
  const fistW = profile ? 70 : 76;
  const fistX = cx - fistW / 2 + (profile ? 6 : 0);
  roundedRect(ctx, fistX, 34, fistW, h - 58, 24);
  ctx.fillStyle = skin;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = INK;
  ctx.stroke();
  // Knuckles of the four folded fingers.
  for (let i = 0; i < 4; i += 1) {
    const kx = fistX + 13 + i * ((fistW - 26) / 3);
    ctx.beginPath();
    ctx.arc(kx, h - 26, 12.5, 0, Math.PI * 2);
    ctx.fillStyle = skin;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }
  // Fold lines between fingers.
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = "rgba(38,50,56,0.55)";
  for (let i = 1; i < 4; i += 1) {
    const fx = fistX + 4 + i * ((fistW - 8) / 4);
    ctx.beginPath();
    ctx.moveTo(fx, h - 52);
    ctx.lineTo(fx, h - 30);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(fistX + 8, h - 54);
  ctx.quadraticCurveTo(cx, h - 44, fistX + fistW - 8, h - 54);
  ctx.stroke();
  // Thumb wrapped across the front.
  ctx.beginPath();
  ctx.ellipse(
    profile ? fistX + fistW - 14 : fistX + 16,
    58, 13, 24, profile ? -0.7 : 0.7, 0, Math.PI * 2,
  );
  ctx.fillStyle = skin;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = INK;
  ctx.stroke();
}

export function makeProceduralCanvas(proceduralId: string): HTMLCanvasElement {
  const size = PROCEDURAL_SIZES[proceduralId] ?? { width: 200, height: 200 };
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const w = size.width;
  const h = size.height;

  switch (proceduralId) {
    case "torso": {
      // Tapered shirt over a pelvis block: the pelvis (pants) covers the
      // hip joints so legs never detach visually when they swing/spread.
      ctx.beginPath();
      ctx.moveTo(38, 26);
      ctx.quadraticCurveTo(38, 10, 62, 10);
      ctx.lineTo(w - 62, 10);
      ctx.quadraticCurveTo(w - 38, 10, w - 38, 26);
      ctx.lineTo(w - 52, 206);
      ctx.lineTo(52, 206);
      ctx.closePath();
      ctx.fillStyle = SHIRT;
      ctx.fill();
      ctx.lineWidth = 7;
      ctx.strokeStyle = INK;
      ctx.stroke();
      // side shading for silhouette readability in motion
      ctx.beginPath();
      ctx.moveTo(w - 62, 14);
      ctx.lineTo(w - 38, 26);
      ctx.lineTo(w - 52, 206);
      ctx.lineTo(w - 78, 206);
      ctx.closePath();
      ctx.fillStyle = SHIRT_DARK;
      ctx.fill();
      // collar with neck opening
      ctx.beginPath();
      ctx.arc(w / 2, 8, 48, 0, Math.PI);
      ctx.fillStyle = SKIN;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(w / 2, 8, 48, Math.PI * 0.12, Math.PI * 0.88);
      ctx.lineWidth = 10;
      ctx.strokeStyle = SHIRT_DARK;
      ctx.stroke();
      // Bright center zip and pull-tab identify the new violet bomber jacket.
      ctx.beginPath();
      ctx.moveTo(w / 2, 56);
      ctx.lineTo(w / 2, 190);
      ctx.lineWidth = 7;
      ctx.strokeStyle = SHIRT_DARK;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(w / 2, 58);
      ctx.lineTo(w / 2, 186);
      ctx.lineWidth = 3;
      ctx.strokeStyle = SHOE;
      ctx.stroke();
      roundedRect(ctx, w / 2 + 4, 76, 12, 20, 4);
      ctx.fillStyle = SHOE;
      ctx.fill();
      // Chest pocket
      roundedRect(ctx, w / 2 - 34, 132, 68, 54, 10);
      ctx.fillStyle = SHIRT_DARK;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.stroke();
      // Re-draw the zipper over the pocket so the center seam stays continuous.
      ctx.beginPath();
      ctx.moveTo(w / 2, 56);
      ctx.lineTo(w / 2, 190);
      ctx.lineWidth = 3;
      ctx.strokeStyle = SHOE;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(w / 2, 158, 7, 0, Math.PI * 2);
      ctx.fillStyle = "#fff1e5";
      ctx.fill();
      // Orange belt echoes the jacket zipper and sneaker accents.
      ctx.fillStyle = SHOE;
      ctx.fillRect(46, 196, w - 92, 28);
      ctx.strokeRect(46, 196, w - 92, 28);
      roundedRect(ctx, w / 2 - 20, 199, 40, 22, 5);
      ctx.fillStyle = "#ffd1a1";
      ctx.fill();
      ctx.stroke();
      // pelvis / shorts covering both hip joints
      roundedRect(ctx, 34, 222, w - 68, 78, 30);
      ctx.fillStyle = PANTS;
      ctx.fill();
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(w / 2, 252);
      ctx.lineTo(w / 2, 296);
      ctx.lineWidth = 6;
      ctx.strokeStyle = PANTS_DARK;
      ctx.stroke();
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(w / 2 + s * 72, 262, 26, Math.PI * 0.05, Math.PI * 0.95);
        ctx.stroke();
      }
      break;
    }
    case "head": {
      // Neck first (behind the chin), long enough to stay inside the
      // torso collar when the head tilts.
      roundedRect(ctx, w / 2 - 34, 178, 68, 66, 16);
      ctx.fillStyle = SKIN;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.fillStyle = "rgba(0,0,0,0.12)";
      ctx.fillRect(w / 2 - 34, 178, 68, 26);
      // ears
      for (const ex of [26, w - 26]) {
        ctx.beginPath();
        ctx.arc(ex, 132, 24, 0, Math.PI * 2);
        ctx.fillStyle = SKIN;
        ctx.fill();
        ctx.lineWidth = 6;
        ctx.strokeStyle = INK;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(w / 2, 124, 104, 0, Math.PI * 2);
      ctx.fillStyle = SKIN;
      ctx.fill();
      ctx.lineWidth = 7;
      ctx.stroke();
      // hair cap
      ctx.beginPath();
      ctx.arc(w / 2, 118, 104, Math.PI * 1.02, Math.PI * 1.98);
      ctx.quadraticCurveTo(w / 2 + 40, 58, w / 2, 72);
      ctx.quadraticCurveTo(w / 2 - 52, 52, w / 2 - 104, 112);
      ctx.closePath();
      ctx.fillStyle = HAIR;
      ctx.fill();
      ctx.stroke();
      // A swept fringe gives the front and profile silhouettes one hairstyle.
      ctx.beginPath();
      ctx.moveTo(w / 2 - 92, 100);
      ctx.quadraticCurveTo(w / 2 - 48, 70, w / 2 - 8, 88);
      ctx.quadraticCurveTo(w / 2 + 34, 104, w / 2 + 98, 78);
      ctx.quadraticCurveTo(w / 2 + 80, 112, w / 2 + 46, 116);
      ctx.quadraticCurveTo(w / 2 + 18, 118, w / 2, 106);
      ctx.quadraticCurveTo(w / 2 - 44, 128, w / 2 - 92, 100);
      ctx.closePath();
      ctx.fillStyle = HAIR;
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 5;
      ctx.stroke();
      // Purple sheen, shared with the side-view hair.
      ctx.beginPath();
      ctx.moveTo(w / 2 - 66, 92);
      ctx.quadraticCurveTo(w / 2 - 8, 76, w / 2 + 48, 94);
      ctx.lineWidth = 5;
      ctx.strokeStyle = "#8e78eb";
      ctx.stroke();
      break;
    }
    case "armUpper": {
      // Shoulder pivot at (50, 20), elbow at (50, 188): caps on both.
      capsule(ctx, w / 2, 20, 64, 168, SKIN, INK);
      jointCap(ctx, w / 2, 188, 27, SKIN);
      // sleeve with rounded shoulder cap centred on the pivot
      ctx.beginPath();
      ctx.moveTo(w / 2 - 40, 116);
      ctx.lineTo(w / 2 - 42, 44);
      ctx.arc(w / 2, 44, 42, Math.PI, 0);
      ctx.lineTo(w / 2 + 40, 116);
      ctx.quadraticCurveTo(w / 2, 132, w / 2 - 40, 116);
      ctx.closePath();
      ctx.fillStyle = SHIRT;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.stroke();
      jointCap(ctx, w / 2, 20, 30, SHIRT);
      // cuff band
      ctx.beginPath();
      ctx.moveTo(w / 2 - 40, 100);
      ctx.quadraticCurveTo(w / 2, 116, w / 2 + 40, 100);
      ctx.lineTo(w / 2 + 40, 116);
      ctx.quadraticCurveTo(w / 2, 132, w / 2 - 40, 116);
      ctx.closePath();
      ctx.fillStyle = SHIRT_DARK;
      ctx.fill();
      break;
    }
    case "armFore": {
      // Elbow pivot at (48, 18), wrist at (48, 150): the hand is its own
      // bone/slot now (open hand / fist variants), so the forearm ends
      // in a rounded wrist cap the hand overlaps.
      capsule(ctx, w / 2, 18, 58, 124, SKIN, INK);
      jointCap(ctx, w / 2, 18, 28, SKIN);
      jointCap(ctx, w / 2, 148, 25, SKIN);
      break;
    }
    case "handOpen": {
      drawOpenHand(ctx, w, h, SKIN, false);
      break;
    }
    case "handFist": {
      drawFist(ctx, w, h, SKIN, false);
      break;
    }
    case "leg": {
      // Hip pivot at (58, 18) with cap; pants leg, ankle, directional
      // shoe (toe to the right; the left leg slot mirrors via scaleX).
      capsule(ctx, w / 2, 18, 86, 178, PANTS, INK);
      jointCap(ctx, w / 2, 18, 36, PANTS);
      // cuff
      ctx.fillStyle = PANTS_DARK;
      ctx.fillRect(w / 2 - 43, 172, 86, 26);
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.strokeRect(w / 2 - 43, 172, 86, 26);
      // ankle
      capsule(ctx, w / 2, 196, 46, 36, SKIN, INK);
      // shoe: heel left, toe right, white sole + toe cap
      ctx.beginPath();
      ctx.moveTo(18, 258);
      ctx.lineTo(18, 232);
      ctx.quadraticCurveTo(18, 218, 36, 218);
      ctx.lineTo(58, 218);
      ctx.quadraticCurveTo(96, 224, 108, 240);
      ctx.quadraticCurveTo(114, 250, 108, 258);
      ctx.closePath();
      ctx.fillStyle = SHOE;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(96, 244, 16, Math.PI * 0.9, Math.PI * 1.9);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      roundedRect(ctx, 12, 254, 100, 16, 8);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.stroke();
      // laces
      ctx.lineWidth = 5;
      ctx.strokeStyle = "#ffffff";
      for (const lx of [44, 58, 72]) {
        ctx.beginPath();
        ctx.moveTo(lx, 226);
        ctx.lineTo(lx + 8, 238);
        ctx.stroke();
      }
      break;
    }
    case "faceSenyum":
    case "faceKedip":
    case "faceKaget":
    case "faceLebar":
    case "faceSemangat": {
      const eyeY = 118;
      const eyeDX = 42;
      ctx.strokeStyle = INK;
      ctx.fillStyle = INK;
      ctx.lineCap = "round";
      if (proceduralId === "faceKedip") {
        ctx.lineWidth = 7;
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(w / 2 + s * eyeDX, eyeY - 6, 15, Math.PI * 0.15, Math.PI * 0.85);
          ctx.stroke();
        }
      } else if (proceduralId === "faceKaget") {
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(w / 2 + s * eyeDX, eyeY, 15, 0, Math.PI * 2);
          ctx.fillStyle = "#ffffff";
          ctx.fill();
          ctx.lineWidth = 5;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(w / 2 + s * eyeDX, eyeY + 2, 6, 0, Math.PI * 2);
          ctx.fillStyle = INK;
          ctx.fill();
        }
        ctx.lineWidth = 6;
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(w / 2 + s * (eyeDX - 16), eyeY - 34);
          ctx.lineTo(w / 2 + s * (eyeDX + 16), eyeY - 42);
          ctx.stroke();
        }
      } else {
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(w / 2 + s * eyeDX, eyeY, 10, 15, 0, 0, Math.PI * 2);
          ctx.fillStyle = INK;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(w / 2 + s * eyeDX + 3, eyeY - 5, 3.5, 0, Math.PI * 2);
          ctx.fillStyle = "#ffffff";
          ctx.fill();
        }
      }
      // Shared brows complement neutral, smiling, and winking expressions.
      if (proceduralId !== "faceSemangat" && proceduralId !== "faceKaget") {
        ctx.lineWidth = 6;
        ctx.strokeStyle = INK;
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(w / 2 + s * (eyeDX - 16), eyeY - 31);
          ctx.quadraticCurveTo(w / 2 + s * eyeDX, eyeY - 36, w / 2 + s * (eyeDX + 16), eyeY - 29);
          ctx.stroke();
        }
      }
      if (proceduralId === "faceSemangat") {
        // Determined brows slanting down toward the nose.
        ctx.lineWidth = 8;
        ctx.strokeStyle = INK;
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(w / 2 + s * (eyeDX + 18), eyeY - 40);
          ctx.lineTo(w / 2 + s * (eyeDX - 14), eyeY - 26);
          ctx.stroke();
        }
      }
      // nose
      ctx.beginPath();
      ctx.moveTo(w / 2 + 4, 132);
      ctx.quadraticCurveTo(w / 2 + 12, 146, w / 2, 150);
      ctx.lineWidth = 5;
      ctx.strokeStyle = INK;
      ctx.stroke();
      // cheeks
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(w / 2 + s * 68, 156, 16, 10, 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(240,145,115,0.42)";
        ctx.fill();
      }
      // mouth
      ctx.strokeStyle = INK;
      if (proceduralId === "faceKaget") {
        ctx.beginPath();
        ctx.ellipse(w / 2, 182, 15, 20, 0, 0, Math.PI * 2);
        ctx.fillStyle = "#7f1d1d";
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.stroke();
      } else if (proceduralId === "faceLebar" || proceduralId === "faceSemangat") {
        ctx.beginPath();
        ctx.arc(w / 2, 164, 34, Math.PI * 0.08, Math.PI * 0.92);
        ctx.closePath();
        ctx.fillStyle = "#7f1d1d";
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(w / 2 - 30, 166, 60, 12);
      } else {
        ctx.beginPath();
        ctx.arc(w / 2, 162, 26, Math.PI * 0.15, Math.PI * 0.85);
        ctx.lineWidth = 7;
        ctx.stroke();
      }
      break;
    }
    case "sideTorso": {
      // Profile torso facing right: chest/belly to the right, back to
      // the left, pelvis block covering the hip joint (104, 225).
      ctx.beginPath();
      ctx.moveTo(62, 44);
      ctx.quadraticCurveTo(66, 20, 96, 16);
      ctx.quadraticCurveTo(140, 14, 158, 52);
      ctx.quadraticCurveTo(176, 96, 166, 142);
      ctx.quadraticCurveTo(160, 176, 154, 198);
      ctx.lineTo(64, 198);
      ctx.quadraticCurveTo(54, 120, 62, 44);
      ctx.closePath();
      ctx.fillStyle = SHIRT;
      ctx.fill();
      ctx.lineWidth = 7;
      ctx.strokeStyle = INK;
      ctx.stroke();
      // Back shading strip.
      ctx.beginPath();
      ctx.moveTo(62, 44);
      ctx.quadraticCurveTo(54, 120, 64, 198);
      ctx.lineTo(88, 198);
      ctx.quadraticCurveTo(80, 110, 88, 26);
      ctx.quadraticCurveTo(68, 28, 62, 44);
      ctx.closePath();
      ctx.fillStyle = SHIRT_DARK;
      ctx.fill();
      // Neck opening + collar.
      ctx.beginPath();
      ctx.ellipse(104, 20, 30, 16, 0, 0, Math.PI);
      ctx.fillStyle = SKIN;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(104, 20, 30, 16, 0, Math.PI * 0.08, Math.PI * 0.92);
      ctx.lineWidth = 9;
      ctx.strokeStyle = SHIRT_DARK;
      ctx.stroke();
      // Chest pocket.
      roundedRect(ctx, 116, 108, 42, 40, 9);
      ctx.fillStyle = SHIRT_DARK;
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = INK;
      ctx.stroke();
      // Forward zipper and small chest pocket match the front-view bomber.
      ctx.beginPath();
      ctx.moveTo(112, 44);
      ctx.quadraticCurveTo(142, 86, 140, 188);
      ctx.lineWidth = 8;
      ctx.strokeStyle = SHIRT_DARK;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(113, 48);
      ctx.quadraticCurveTo(143, 94, 141, 186);
      ctx.lineWidth = 3;
      ctx.strokeStyle = SHOE;
      ctx.stroke();
      roundedRect(ctx, 116, 90, 12, 18, 4);
      ctx.fillStyle = SHOE;
      ctx.fill();
      // Shirt flap below the belt line: fills the waist when the chest
      // leans against the pelvis during run/punch poses.
      ctx.beginPath();
      ctx.moveTo(56, 188);
      ctx.lineTo(162, 188);
      ctx.lineTo(158, 252);
      ctx.quadraticCurveTo(108, 266, 60, 252);
      ctx.closePath();
      ctx.fillStyle = SHIRT;
      ctx.fill();
      // Orange belt and zipper echo the front-view jacket details.
      ctx.fillStyle = SHOE;
      ctx.fillRect(58, 192, 102, 24);
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.strokeRect(58, 192, 102, 24);
      // Pelvis / shorts covering the hip joints.
      roundedRect(ctx, 36, 206, 142, 82, 30);
      ctx.fillStyle = PANTS;
      ctx.fill();
      ctx.lineWidth = 7;
      ctx.stroke();
      jointCap(ctx, 104, 228, 38, PANTS);
      ctx.beginPath();
      ctx.arc(128, 238, 22, Math.PI * 0.1, Math.PI * 0.9);
      ctx.lineWidth = 5;
      ctx.strokeStyle = PANTS_DARK;
      ctx.stroke();
      break;
    }
    case "sideHead": {
      // Profile head facing right; neck pivot at (100, 215). The face
      // expressions are separate frame-by-frame assets on the same
      // canvas registration.
      roundedRect(ctx, 76, 176, 54, 78, 16);
      ctx.fillStyle = SKIN;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.fillStyle = "rgba(0,0,0,0.12)";
      ctx.fillRect(76, 176, 54, 24);
      // Skull + face profile with nose, lips and chin.
      ctx.beginPath();
      ctx.moveTo(162, 52);
      ctx.quadraticCurveTo(182, 78, 184, 102);
      ctx.quadraticCurveTo(204, 118, 202, 130);
      ctx.quadraticCurveTo(200, 140, 186, 140);
      ctx.quadraticCurveTo(194, 152, 188, 160);
      ctx.quadraticCurveTo(186, 182, 164, 196);
      ctx.quadraticCurveTo(128, 212, 92, 200);
      ctx.quadraticCurveTo(44, 186, 34, 122);
      ctx.quadraticCurveTo(28, 58, 88, 32);
      ctx.quadraticCurveTo(132, 22, 162, 52);
      ctx.closePath();
      ctx.fillStyle = SKIN;
      ctx.fill();
      ctx.lineWidth = 7;
      ctx.strokeStyle = INK;
      ctx.stroke();
      // Ear.
      ctx.beginPath();
      ctx.ellipse(102, 124, 15, 20, 0, 0, Math.PI * 2);
      ctx.fillStyle = SKIN;
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(104, 124, 7, Math.PI * 0.4, Math.PI * 1.5);
      ctx.stroke();
      // Hair over the top and back of the skull, sideburn in front of ear.
      ctx.beginPath();
      ctx.moveTo(166, 56);
      ctx.quadraticCurveTo(132, 20, 86, 30);
      ctx.quadraticCurveTo(30, 44, 32, 118);
      ctx.quadraticCurveTo(34, 156, 58, 176);
      ctx.quadraticCurveTo(56, 120, 76, 92);
      ctx.quadraticCurveTo(104, 62, 146, 66);
      ctx.quadraticCurveTo(162, 68, 166, 56);
      ctx.closePath();
      ctx.fillStyle = HAIR;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.stroke();
      roundedRect(ctx, 118, 84, 16, 44, 8);
      ctx.fillStyle = HAIR;
      ctx.fill();
      // Swept fringe and violet sheen echo the front-view silhouette.
      ctx.beginPath();
      ctx.moveTo(162, 56);
      ctx.quadraticCurveTo(128, 44, 112, 63);
      ctx.quadraticCurveTo(86, 88, 56, 98);
      ctx.quadraticCurveTo(66, 64, 85, 45);
      ctx.quadraticCurveTo(130, 20, 162, 56);
      ctx.closePath();
      ctx.fillStyle = HAIR;
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(138, 45);
      ctx.quadraticCurveTo(116, 53, 89, 75);
      ctx.lineWidth = 5;
      ctx.strokeStyle = "#8e78eb";
      ctx.stroke();
      break;
    }
    case "sideArmUpper":
    case "sideArmUpperFar": {
      const far = proceduralId.endsWith("Far");
      const skin = far ? SKIN_DARK : SKIN;
      const sleeve = far ? SHIRT_FAR : SHIRT;
      capsule(ctx, w / 2, 20, 58, 150, skin, INK);
      jointCap(ctx, w / 2, 170, 26, skin);
      ctx.beginPath();
      ctx.moveTo(w / 2 - 38, 108);
      ctx.lineTo(w / 2 - 40, 42);
      ctx.arc(w / 2, 42, 40, Math.PI, 0);
      ctx.lineTo(w / 2 + 38, 108);
      ctx.quadraticCurveTo(w / 2, 124, w / 2 - 38, 108);
      ctx.closePath();
      ctx.fillStyle = sleeve;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.stroke();
      jointCap(ctx, w / 2, 20, 35, sleeve);
      ctx.beginPath();
      ctx.moveTo(w / 2 - 38, 94);
      ctx.quadraticCurveTo(w / 2, 110, w / 2 + 38, 94);
      ctx.lineTo(w / 2 + 38, 108);
      ctx.quadraticCurveTo(w / 2, 124, w / 2 - 38, 108);
      ctx.closePath();
      ctx.fillStyle = far ? "#063d44" : SHIRT_DARK;
      ctx.fill();
      break;
    }
    case "sideArmFore":
    case "sideArmForeFar": {
      const far = proceduralId.endsWith("Far");
      const skin = far ? SKIN_DARK : SKIN;
      capsule(ctx, w / 2, 20, 52, 128, skin, INK);
      jointCap(ctx, w / 2, 20, 26, skin);
      jointCap(ctx, w / 2, 152, 23, skin);
      break;
    }
    case "sideHandOpen":
    case "sideHandOpenFar": {
      drawOpenHand(ctx, w, h, proceduralId.endsWith("Far") ? SKIN_DARK : SKIN, true);
      break;
    }
    case "sideHandFist":
    case "sideHandFistFar": {
      drawFist(ctx, w, h, proceduralId.endsWith("Far") ? SKIN_DARK : SKIN, true);
      break;
    }
    case "sideThigh":
    case "sideThighFar": {
      const far = proceduralId.endsWith("Far");
      const pants = far ? PANTS_FAR : PANTS;
      capsule(ctx, w / 2, 20, 84, 165, pants, INK);
      jointCap(ctx, w / 2, 20, 38, pants);
      jointCap(ctx, w / 2, 185, 33, pants);
      // Front crease + pocket hint.
      ctx.beginPath();
      ctx.moveTo(w / 2 + 22, 44);
      ctx.quadraticCurveTo(w / 2 + 30, 110, w / 2 + 20, 168);
      ctx.lineWidth = 5;
      ctx.strokeStyle = far ? "#1d2f45" : PANTS_DARK;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(w / 2 + 16, 58, 20, Math.PI * 0.05, Math.PI * 0.85);
      ctx.stroke();
      break;
    }
    case "sideShin":
    case "sideShinFar": {
      const far = proceduralId.endsWith("Far");
      const pants = far ? PANTS_FAR : PANTS;
      const skin = far ? SKIN_DARK : SKIN;
      capsule(ctx, w / 2, 20, 64, 132, pants, INK);
      jointCap(ctx, w / 2, 20, 31, pants);
      // Cuff.
      ctx.fillStyle = far ? "#1d2f45" : PANTS_DARK;
      ctx.fillRect(w / 2 - 32, 128, 64, 24);
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.strokeRect(w / 2 - 32, 128, 64, 24);
      // Ankle.
      capsule(ctx, w / 2, 150, 42, 38, skin, INK);
      jointCap(ctx, w / 2, 185, 20, skin);
      break;
    }
    case "sideFoot":
    case "sideFootFar": {
      // Ankle pivot at (55, 35); toe points right (facing direction),
      // heel at the left, flat sole for stance, toe cap for toe-off.
      const far = proceduralId.endsWith("Far");
      ctx.beginPath();
      ctx.moveTo(20, 72);
      ctx.lineTo(20, 44);
      ctx.quadraticCurveTo(20, 28, 40, 28);
      ctx.lineTo(66, 28);
      ctx.quadraticCurveTo(112, 34, 146, 52);
      ctx.quadraticCurveTo(162, 60, 158, 72);
      ctx.closePath();
      ctx.fillStyle = far ? SHOE_FAR : SHOE;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(140, 60, 17, Math.PI * 0.85, Math.PI * 1.95);
      ctx.fillStyle = far ? "#d8d8d8" : "#ffffff";
      ctx.fill();
      roundedRect(ctx, 12, 68, 152, 17, 8);
      ctx.fillStyle = far ? "#d8d8d8" : "#ffffff";
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.lineWidth = 5;
      ctx.strokeStyle = "#ffffff";
      for (const lx of [52, 68, 84]) {
        ctx.beginPath();
        ctx.moveTo(lx, 38);
        ctx.lineTo(lx + 9, 50);
        ctx.stroke();
      }
      break;
    }
    case "faceSideSenyum":
    case "faceSideKedip":
    case "faceSideKaget":
    case "faceSideLebar":
    case "faceSideSemangat": {
      // Profile face on the sideHead registration: eye (150,112),
      // mouth (168,164). Locked across expressions.
      ctx.strokeStyle = INK;
      ctx.fillStyle = INK;
      ctx.lineCap = "round";
      if (proceduralId === "faceSideKedip") {
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(150, 106, 14, Math.PI * 0.15, Math.PI * 0.85);
        ctx.stroke();
      } else if (proceduralId === "faceSideKaget") {
        ctx.beginPath();
        ctx.arc(150, 112, 15, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(154, 114, 6, 0, Math.PI * 2);
        ctx.fillStyle = INK;
        ctx.fill();
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(134, 82);
        ctx.lineTo(166, 76);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.ellipse(150, 112, 9, 15, 0, 0, Math.PI * 2);
        ctx.fillStyle = INK;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(153, 106, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.lineWidth = proceduralId === "faceSideSemangat" ? 8 : 6;
        ctx.strokeStyle = INK;
        ctx.beginPath();
        if (proceduralId === "faceSideSemangat") {
          ctx.moveTo(132, 84);
          ctx.lineTo(166, 96);
        } else {
          ctx.moveTo(134, 88);
          ctx.quadraticCurveTo(150, 80, 166, 88);
        }
        ctx.stroke();
      }
      // The wink expression needs a brow; other profiles already draw one above.
      if (proceduralId === "faceSideKedip") {
        ctx.beginPath();
        ctx.moveTo(132, 85);
        ctx.quadraticCurveTo(148, 76, 166, 83);
        ctx.lineWidth = 6;
        ctx.strokeStyle = INK;
        ctx.stroke();
      }
      // Cheek.
      ctx.beginPath();
      ctx.ellipse(138, 150, 15, 10, 0, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(240,145,115,0.42)";
      ctx.fill();
      // Mouth.
      ctx.strokeStyle = INK;
      if (proceduralId === "faceSideKaget") {
        ctx.beginPath();
        ctx.ellipse(168, 168, 11, 15, 0, 0, Math.PI * 2);
        ctx.fillStyle = "#7f1d1d";
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.stroke();
      } else if (proceduralId === "faceSideLebar" || proceduralId === "faceSideSemangat") {
        ctx.beginPath();
        ctx.arc(158, 156, 24, Math.PI * 0.05, Math.PI * 0.72);
        ctx.quadraticCurveTo(168, 176, 182, 158);
        ctx.closePath();
        ctx.fillStyle = "#7f1d1d";
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(146, 158, 34, 9);
      } else {
        ctx.beginPath();
        ctx.arc(158, 154, 20, Math.PI * 0.12, Math.PI * 0.72);
        ctx.lineWidth = 7;
        ctx.stroke();
      }
      break;
    }
    default: {
      roundedRect(ctx, 8, 8, w - 16, h - 16, 24);
      ctx.fillStyle = "#90a4ae";
      ctx.fill();
      break;
    }
  }
  return canvas;
}

// ---------------------------------------------------------------------------
// Sample + blank documents
// ---------------------------------------------------------------------------

function proceduralAsset(id: string, name: string, proceduralId: string): Asset {
  const size = PROCEDURAL_SIZES[proceduralId] ?? { width: 200, height: 200 };
  return {
    id,
    name,
    kind: "procedural",
    proceduralId,
    width: size.width,
    height: size.height,
  };
}

function key(frame: number, x: number, y: number, rotation: number, interp: Interp = "smooth"): Keyframe {
  return { id: uid("key"), frame, x, y, rotation, interp };
}

// ---------------------------------------------------------------------------
// Preset animation clips
//
// Presets are authored as offsets from each bone's rest pose
// [frame, dx, dy, rotationOffsetDeg, interp?], so the same clip can be
// built on the sample character or applied to a user rig whose bones carry
// matching names (Root/Pinggul/Dada/Kepala/Lengan…/Kaki…). The sample rig
// is front-facing with one bone per leg (no knee) and two-segment arms, so
// locomotion is a readable in-place cycle, not a realistic side-view gait.
// ---------------------------------------------------------------------------

export type BoneRole =
  | "root"
  | "pinggul"
  | "dada"
  | "kepala"
  | "lenganAtasKanan"
  | "lenganBawahKanan"
  | "tanganKanan"
  | "lenganAtasKiri"
  | "lenganBawahKiri"
  | "tanganKiri"
  | "kakiKanan"
  | "kakiKiri"
  // Tampak samping: dekat = sisi penonton, jauh = sisi seberang.
  | "lenganAtasDekat"
  | "lenganBawahDekat"
  | "tanganDekat"
  | "lenganAtasJauh"
  | "lenganBawahJauh"
  | "tanganJauh"
  | "pahaDekat"
  | "betisDekat"
  | "kakiDekat"
  | "pahaJauh"
  | "betisJauh"
  | "kakiJauh";

export const BONE_ROLE_LABELS: Record<BoneRole, string> = {
  root: "Root",
  pinggul: "Pinggul",
  dada: "Dada",
  kepala: "Kepala",
  lenganAtasKanan: "Lengan atas kanan",
  lenganBawahKanan: "Lengan bawah kanan",
  tanganKanan: "Tangan kanan",
  lenganAtasKiri: "Lengan atas kiri",
  lenganBawahKiri: "Lengan bawah kiri",
  tanganKiri: "Tangan kiri",
  kakiKanan: "Kaki kanan",
  kakiKiri: "Kaki kiri",
  lenganAtasDekat: "Lengan atas dekat",
  lenganBawahDekat: "Lengan bawah dekat",
  tanganDekat: "Tangan dekat",
  lenganAtasJauh: "Lengan atas jauh",
  lenganBawahJauh: "Lengan bawah jauh",
  tanganJauh: "Tangan jauh",
  pahaDekat: "Paha dekat",
  betisDekat: "Betis dekat",
  kakiDekat: "Kaki dekat",
  pahaJauh: "Paha jauh",
  betisJauh: "Betis jauh",
  kakiJauh: "Kaki jauh",
};

export type FaceRole = "senyum" | "kedip" | "kaget" | "lebar" | "semangat";

type PresetKey = [number, number, number, number] | [number, number, number, number, Interp];

export type HandVariant = "terbuka" | "kepalan";

export interface PresetClipSpec {
  id: string;
  name: string;
  /** Which character view the preset was authored for. */
  view: "depan" | "samping";
  duration: number;
  markers: [number, string][];
  tracks: Partial<Record<BoneRole, PresetKey[]>>;
  /** Face exposures [expression, durationFrames]; sums to the clip duration. */
  face: [FaceRole, number][];
  /**
   * Timed hand-variant swaps per hand bone role: [frame, variant].
   * Terbuka = open fingered hand, kepalan = fist (punch/run beats).
   */
  handSwaps?: Partial<Record<BoneRole, [number, HandVariant][]>>;
}

/** Shift a key list by half a cycle (far side = near side phase + 1/2). */
function shiftKeys(keys: PresetKey[], offset: number, duration: number): PresetKey[] {
  return keys
    .map((k) => {
      const frame = (k[0] + offset) % duration;
      return (k.length === 5
        ? [frame, k[1], k[2], k[3], k[4]]
        : [frame, k[1], k[2], k[3]]) as PresetKey;
    })
    .sort((a, b) => a[0] - b[0]);
}

export const PRESET_CLIPS: PresetClipSpec[] = [
  {
    id: "clip-diam",
    name: "Diam",
    view: "depan",
    duration: 48,
    markers: [[0, "Mulai"]],
    tracks: {
      root: [[0, 0, 0, 0], [12, 0, -6, 0], [24, 0, 0, 0], [36, 0, -6, 0]],
      dada: [[0, 0, 0, 0], [12, 0, -4, 1.5], [24, 0, 0, 0], [36, 0, -4, -1.5]],
      kepala: [[0, 0, 0, -2], [16, 0, 0, 2], [32, 0, 0, -1]],
      lenganAtasKanan: [[0, 0, 0, 0], [12, 0, 0, -3], [24, 0, 0, 0], [36, 0, 0, -3]],
      lenganBawahKanan: [[0, 0, 0, -2], [12, 0, 0, -6], [24, 0, 0, -2], [36, 0, 0, -6]],
      lenganAtasKiri: [[0, 0, 0, 0], [12, 0, 0, 3], [24, 0, 0, 0], [36, 0, 0, 3]],
      lenganBawahKiri: [[0, 0, 0, 2], [12, 0, 0, 6], [24, 0, 0, 2], [36, 0, 0, 6]],
      tanganKanan: [[0, 0, 0, -4], [12, 0, 0, -10], [24, 0, 0, -4], [36, 0, 0, -10]],
      tanganKiri: [[0, 0, 0, 4], [12, 0, 0, 10], [24, 0, 0, 4], [36, 0, 0, 10]],
    },
    face: [["senyum", 18], ["kedip", 3], ["senyum", 18], ["kedip", 3], ["lebar", 6]],
    handSwaps: { tanganKanan: [[0, "terbuka"]], tanganKiri: [[0, "terbuka"]] },
  },
  {
    id: "clip-melambai",
    name: "Melambai",
    view: "depan",
    duration: 48,
    markers: [[0, "Mulai"], [24, "Beat"]],
    tracks: {
      root: [[0, 0, 0, 0], [12, 0, -14, 0], [24, 0, 0, 0], [36, 0, -14, 0]],
      dada: [[0, 0, 0, -2], [24, 0, 0, 2]],
      kepala: [[0, 0, 0, -6], [16, 0, 0, 5], [32, 0, 0, -4]],
      lenganAtasKanan: [[0, 0, 0, -14], [24, 0, 0, -2]],
      lenganBawahKanan: [
        [0, 0, 0, -140], [8, 0, 0, -96], [16, 0, 0, -140],
        [24, 0, 0, -96], [32, 0, 0, -140], [40, 0, 0, -96],
      ],
      lenganAtasKiri: [[0, 0, 0, 0], [24, 0, 0, 8]],
      tanganKanan: [
        [0, 0, 0, -22], [8, 0, 0, 16], [16, 0, 0, -22],
        [24, 0, 0, 16], [32, 0, 0, -22], [40, 0, 0, 16],
      ],
      tanganKiri: [[0, 0, 0, 4], [24, 0, 0, 10]],
    },
    face: [
      ["senyum", 10], ["kedip", 4], ["senyum", 10], ["kedip", 4],
      ["kaget", 8], ["kedip", 4], ["lebar", 8],
    ],
    handSwaps: { tanganKanan: [[0, "terbuka"]], tanganKiri: [[0, "terbuka"]] },
  },
  {
    // Contact at 0 (right) and 16 (left), passing at 8/24 with the swinging
    // leg lifted; arms counter-swing, hips/chest counter-rotate, head stays
    // comparatively stable. Frame 31 wraps into frame 0.
    id: "clip-berjalan",
    name: "Berjalan",
    view: "depan",
    duration: 32,
    markers: [[0, "Kontak kanan"], [8, "Passing"], [16, "Kontak kiri"], [24, "Passing"]],
    tracks: {
      root: [[0, 10, 6, 0], [8, 0, -8, 0], [16, -10, 6, 0], [24, 0, -8, 0]],
      pinggul: [[0, 0, 0, -4], [8, 0, 0, 0], [16, 0, 0, 4], [24, 0, 0, 0]],
      dada: [[0, 0, 0, 4], [8, 0, 0, 0], [16, 0, 0, -4], [24, 0, 0, 0]],
      kepala: [[0, 0, 0, -3], [8, 0, 0, 0], [16, 0, 0, 3], [24, 0, 0, 0]],
      lenganAtasKanan: [[0, 0, 0, 12], [8, 0, 0, 0], [16, 0, 0, -16], [24, 0, 0, 0]],
      lenganBawahKanan: [[0, 0, 0, -10], [8, 0, 0, -18], [16, 0, 0, -26], [24, 0, 0, -18]],
      lenganAtasKiri: [[0, 0, 0, 16], [8, 0, 0, 0], [16, 0, 0, -12], [24, 0, 0, 0]],
      lenganBawahKiri: [[0, 0, 0, 26], [8, 0, 0, 18], [16, 0, 0, 10], [24, 0, 0, 18]],
      kakiKanan: [[0, 0, 0, -16], [8, 0, -4, -2], [16, 0, 0, 10], [24, 0, -22, -2]],
      kakiKiri: [[0, 0, 0, -10], [8, 0, -22, 2], [16, 0, 0, 16], [24, 0, -4, 2]],
      tanganKanan: [[0, 0, 0, -14], [8, 0, 0, -6], [16, 0, 0, -2], [24, 0, 0, -6]],
      tanganKiri: [[0, 0, 0, 2], [8, 0, 0, 6], [16, 0, 0, 14], [24, 0, 0, 6]],
    },
    face: [["senyum", 12], ["kedip", 3], ["senyum", 14], ["kedip", 3]],
    handSwaps: { tanganKanan: [[0, "terbuka"]], tanganKiri: [[0, "terbuka"]] },
  },
  {
    // Faster and bigger than Berjalan: forward lean, bent pumping arms,
    // and an airborne phase (root high, both legs tucked) at 6/18.
    id: "clip-berlari",
    name: "Berlari",
    view: "depan",
    duration: 24,
    markers: [[0, "Kontak kanan"], [6, "Melayang"], [12, "Kontak kiri"], [18, "Melayang"]],
    tracks: {
      root: [[0, 14, 10, 0], [6, 0, -26, 0], [12, -14, 10, 0], [18, 0, -26, 0]],
      pinggul: [[0, 0, 0, -6], [6, 0, 0, 0], [12, 0, 0, 6], [18, 0, 0, 0]],
      dada: [[0, 0, 0, -13], [6, 0, 0, -7], [12, 0, 0, -1], [18, 0, 0, -7]],
      kepala: [[0, 0, 0, 3], [6, 0, 0, 6], [12, 0, 0, 9], [18, 0, 0, 6]],
      lenganAtasKanan: [[0, 0, 0, 18], [6, 0, 0, 0], [12, 0, 0, -22], [18, 0, 0, 0]],
      lenganBawahKanan: [[0, 0, 0, -64], [6, 0, 0, -78], [12, 0, 0, -92], [18, 0, 0, -78]],
      lenganAtasKiri: [[0, 0, 0, 22], [6, 0, 0, 0], [12, 0, 0, -18], [18, 0, 0, 0]],
      lenganBawahKiri: [[0, 0, 0, 92], [6, 0, 0, 78], [12, 0, 0, 64], [18, 0, 0, 78]],
      kakiKanan: [[0, 0, 0, -26], [6, 0, -34, -4], [12, 0, 0, 16], [18, 0, -38, -4]],
      kakiKiri: [[0, 0, 0, -16], [6, 0, -38, 4], [12, 0, 0, 26], [18, 0, -34, 4]],
      tanganKanan: [[0, 0, 0, -12], [6, 0, 0, -4], [12, 0, 0, 4], [18, 0, 0, -4]],
      tanganKiri: [[0, 0, 0, -4], [6, 0, 0, 4], [12, 0, 0, 12], [18, 0, 0, 4]],
    },
    face: [["semangat", 10], ["kedip", 2], ["semangat", 10], ["kedip", 2]],
    handSwaps: { tanganKanan: [[0, "kepalan"]], tanganKiri: [[0, "kepalan"]] },
  },
  {
    // Anticipation winds back to frame 6, strike lands fast at 9, holds
    // through 12 (step), then recovers to stance by 20.
    id: "clip-memukul",
    name: "Memukul",
    view: "depan",
    duration: 36,
    markers: [[6, "Antisipasi"], [9, "Hantaman"], [20, "Pulih"]],
    tracks: {
      root: [
        [0, 0, 0, 0], [6, -22, 10, 0, "linear"], [9, 30, -4, 0, "step"],
        [12, 30, -4, 0], [20, 0, 0, 0], [28, 0, -4, 0],
      ],
      pinggul: [[0, 0, 0, 0], [6, 0, 0, 8, "linear"], [9, 0, 0, -10, "step"], [12, 0, 0, -10], [20, 0, 0, 0]],
      dada: [[0, 0, 0, 0], [6, 0, 0, 12, "linear"], [9, 0, 0, -14, "step"], [12, 0, 0, -14], [20, 0, 0, 0]],
      kepala: [[0, 0, 0, 0], [6, 0, 0, 6, "linear"], [9, 0, 0, -6, "step"], [12, 0, 0, -6], [20, 0, 0, 0]],
      lenganAtasKanan: [[0, 0, 0, -6], [6, 0, 0, 26, "linear"], [9, 0, 0, -52, "step"], [12, 0, 0, -52], [20, 0, 0, -6]],
      lenganBawahKanan: [[0, 0, 0, -30], [6, 0, 0, -150, "linear"], [9, 0, 0, 2, "step"], [12, 0, 0, 2], [20, 0, 0, -30]],
      lenganAtasKiri: [[0, 0, 0, 10], [6, 0, 0, 22, "linear"], [9, 0, 0, -6, "step"], [12, 0, 0, -6], [20, 0, 0, 10]],
      lenganBawahKiri: [[0, 0, 0, 88], [6, 0, 0, 105, "linear"], [9, 0, 0, 80, "step"], [12, 0, 0, 80], [20, 0, 0, 88]],
      kakiKanan: [[0, 0, 0, -10], [6, 0, 0, -16, "linear"], [9, 0, 0, -20, "step"], [12, 0, 0, -20], [20, 0, 0, -10]],
      kakiKiri: [[0, 0, 0, 12], [6, 0, 0, 8, "linear"], [9, 0, 0, 16, "step"], [12, 0, 0, 16], [20, 0, 0, 12]],
      tanganKanan: [[0, 0, 0, -18], [6, 0, 0, -32, "linear"], [9, 0, 0, 0, "step"], [12, 0, 0, 0], [20, 0, 0, -18]],
      tanganKiri: [[0, 0, 0, 14], [6, 0, 0, 22, "linear"], [9, 0, 0, 10, "step"], [12, 0, 0, 10], [20, 0, 0, 14]],
    },
    face: [["senyum", 6], ["semangat", 3], ["kaget", 4], ["lebar", 8], ["senyum", 12], ["kedip", 3]],
    handSwaps: {
      tanganKanan: [[0, "terbuka"], [4, "kepalan"], [24, "terbuka"]],
      tanganKiri: [[0, "terbuka"], [4, "kepalan"], [24, "terbuka"]],
    },
  },
  {
    // Crouch anticipation at 8, launch stretch at 12, peak at 20, fast
    // fall to a bent landing at 32, back to standing by 40.
    id: "clip-melompat",
    name: "Melompat",
    view: "depan",
    duration: 48,
    markers: [[8, "Jongkok"], [20, "Puncak"], [32, "Mendarat"]],
    tracks: {
      root: [
        [0, 0, 0, 0], [8, 0, 52, 0, "linear"], [12, 0, -28, 0],
        [20, 0, -108, 0], [26, 0, -72, 0, "linear"], [32, 0, 48, 0], [40, 0, 0, 0],
      ],
      dada: [[0, 0, 0, 0], [8, 0, 0, 10], [12, 0, 0, -6], [20, 0, 0, -4], [26, 0, 0, 4], [32, 0, 0, 10], [40, 0, 0, 0]],
      kepala: [[0, 0, 0, 0], [8, 0, 0, -6], [12, 0, 0, 4], [20, 0, 0, 2], [26, 0, 0, -2], [32, 0, 0, -6], [40, 0, 0, 0]],
      lenganAtasKanan: [[0, 0, 0, 0], [8, 0, 0, 20], [12, 0, 0, -112], [20, 0, 0, -106], [26, 0, 0, -70], [32, 0, 0, -30], [40, 0, 0, 0]],
      lenganBawahKanan: [[0, 0, 0, -6], [8, 0, 0, -4], [12, 0, 0, -18], [20, 0, 0, -24], [26, 0, 0, -30], [32, 0, 0, -20], [40, 0, 0, -6]],
      lenganAtasKiri: [[0, 0, 0, 0], [8, 0, 0, -20], [12, 0, 0, 112], [20, 0, 0, 106], [26, 0, 0, 70], [32, 0, 0, 30], [40, 0, 0, 0]],
      lenganBawahKiri: [[0, 0, 0, 6], [8, 0, 0, 4], [12, 0, 0, 18], [20, 0, 0, 24], [26, 0, 0, 30], [32, 0, 0, 20], [40, 0, 0, 6]],
      kakiKanan: [[0, 0, 0, 0], [8, 0, 0, -16], [12, 0, 10, 8], [20, 0, 14, 10], [26, 0, 6, -6], [32, 0, 0, -16], [40, 0, 0, 0]],
      kakiKiri: [[0, 0, 0, 0], [8, 0, 0, 16], [12, 0, 10, -8], [20, 0, 14, -10], [26, 0, 6, 6], [32, 0, 0, 16], [40, 0, 0, 0]],
      tanganKanan: [[0, 0, 0, -6], [8, 0, 0, -14], [12, 0, 0, -26], [20, 0, 0, -18], [32, 0, 0, -10], [40, 0, 0, -6]],
      tanganKiri: [[0, 0, 0, 6], [8, 0, 0, 14], [12, 0, 0, 26], [20, 0, 0, 18], [32, 0, 0, 10], [40, 0, 0, 6]],
    },
    face: [["senyum", 8], ["semangat", 4], ["kaget", 9], ["lebar", 12], ["senyum", 12], ["kedip", 3]],
    handSwaps: { tanganKanan: [[0, "terbuka"]], tanganKiri: [[0, "terbuka"]] },
  },
];


// ---------------------------------------------------------------------------
// Preset tampak samping (profil menghadap kanan)
//
// Sign convention: limb bones point down (+Y). Negative rotation swings
// the limb FORWARD (toward facing/right), positive swings it BACK.
// Knee bend is positive (shin folds backward), elbow bend negative
// (forearm folds forward), toe-down is positive, toe-up negative.
// Torso/head children point up, so positive dada rotation leans forward.
// Far-side tracks are the near-side tracks shifted half a cycle.
// ---------------------------------------------------------------------------

const WALK_PAHA: PresetKey[] = [
  [0, 0, 0, -28, "linear"], [4, 0, 0, -15, "linear"], [8, 0, 0, -1, "linear"],
  [12, 0, 0, 14, "linear"], [16, 0, 0, 27, "linear"], [20, 0, 0, 12, "linear"],
  [24, 0, 0, -6, "linear"], [28, 0, 0, -21, "linear"],
];
const WALK_BETIS: PresetKey[] = [
  [0, 0, 0, 5, "linear"], [4, 0, 0, 17, "linear"], [8, 0, 0, 7, "linear"],
  [12, 0, 0, 13, "linear"], [16, 0, 0, 30, "linear"], [20, 0, 0, 56, "linear"],
  [24, 0, 0, 47, "linear"], [28, 0, 0, 19, "linear"],
];
const WALK_KAKI: PresetKey[] = [
  [0, 0, 0, -8, "linear"], [4, 0, 0, -2, "linear"], [8, 0, 0, -4, "linear"],
  [12, 0, 0, 8, "linear"], [16, 0, 0, 22, "linear"], [20, 0, 0, 2, "linear"],
  [24, 0, 0, -8, "linear"], [28, 0, 0, -6, "linear"],
];
const WALK_LENGAN: PresetKey[] = [
  [0, 0, 0, 19], [8, 0, 0, 1], [16, 0, 0, -21], [24, 0, 0, -1],
];
const WALK_SIKU: PresetKey[] = [
  [0, 0, 0, -16], [8, 0, 0, -27], [16, 0, 0, -40], [24, 0, 0, -27],
];
const WALK_TANGAN: PresetKey[] = [
  [0, 0, 0, 8], [8, 0, 0, -4], [16, 0, 0, -12], [24, 0, 0, -4],
];

const RUN_PAHA: PresetKey[] = [
  [0, 0, 0, -30, "linear"], [3, 0, 0, -13, "linear"], [6, 0, 0, 31, "linear"],
  [9, 0, 0, 7, "linear"], [12, 0, 0, -35, "linear"], [15, 0, 0, -44, "linear"],
  [18, 0, 0, -35, "linear"],
];
const RUN_BETIS: PresetKey[] = [
  [0, 0, 0, 30, "linear"], [3, 0, 0, 52, "linear"], [6, 0, 0, 19, "linear"],
  [9, 0, 0, 98, "linear"], [12, 0, 0, 86, "linear"], [15, 0, 0, 36, "linear"],
  [18, 0, 0, 23, "linear"],
];
const RUN_KAKI: PresetKey[] = [
  [0, 0, 0, -6, "linear"], [3, 0, 0, -8, "linear"], [6, 0, 0, 30, "linear"],
  [9, 0, 0, 18, "linear"], [12, 0, 0, -14, "linear"], [15, 0, 0, -10, "linear"],
  [18, 0, 0, -4, "linear"],
];
const RUN_LENGAN: PresetKey[] = [
  [0, 0, 0, 30], [3, 0, 0, 14], [6, 0, 0, -30], [9, 0, 0, -34],
  [12, 0, 0, 22], [15, 0, 0, 34], [18, 0, 0, 32],
];
const RUN_SIKU: PresetKey[] = [
  [0, 0, 0, -70], [3, 0, 0, -80], [6, 0, 0, -96], [9, 0, 0, -92],
  [12, 0, 0, -74], [15, 0, 0, -68], [18, 0, 0, -68],
];
const RUN_TANGAN: PresetKey[] = [
  [0, 0, 0, 6], [6, 0, 0, -8], [12, 0, 0, 6], [18, 0, 0, 6],
];

export const SIDE_PRESET_CLIPS: PresetClipSpec[] = [
  {
    id: "clip-samping-diam",
    name: "Diam (samping)",
    view: "samping",
    duration: 48,
    markers: [[0, "Mulai"]],
    tracks: {
      root: [[0, 0, 0, 0], [12, 0, -5, 0], [24, 0, 0, 0], [36, 0, -5, 0]],
      dada: [[0, 0, 0, 2], [12, 0, 0, 4], [24, 0, 0, 2], [36, 0, 0, 4]],
      kepala: [[0, 0, 0, -2], [16, 0, 0, 1], [32, 0, 0, -3]],
      lenganAtasDekat: [[0, 0, 0, 2], [12, 0, 0, -2], [24, 0, 0, 2], [36, 0, 0, -2]],
      lenganBawahDekat: [[0, 0, 0, -12], [12, 0, 0, -18], [24, 0, 0, -12], [36, 0, 0, -18]],
      tanganDekat: [[0, 0, 0, 4], [12, 0, 0, -3], [24, 0, 0, 4], [36, 0, 0, -3]],
      lenganAtasJauh: [[0, 0, 0, 5], [12, 0, 0, 1], [24, 0, 0, 5], [36, 0, 0, 1]],
      lenganBawahJauh: [[0, 0, 0, -10], [12, 0, 0, -16], [24, 0, 0, -10], [36, 0, 0, -16]],
      tanganJauh: [[0, 0, 0, 4], [24, 0, 0, 4]],
      pahaDekat: [[0, 0, 0, -3], [24, 0, 0, -3]],
      betisDekat: [[0, 0, 0, 6], [24, 0, 0, 6]],
      kakiDekat: [[0, 0, 0, -3], [24, 0, 0, -3]],
      pahaJauh: [[0, 0, 0, 4], [24, 0, 0, 4]],
      betisJauh: [[0, 0, 0, 8], [24, 0, 0, 8]],
      kakiJauh: [[0, 0, 0, -4], [24, 0, 0, -4]],
    },
    face: [["senyum", 18], ["kedip", 3], ["senyum", 18], ["kedip", 3], ["lebar", 6]],
    handSwaps: { tanganDekat: [[0, "terbuka"]], tanganJauh: [[0, "terbuka"]] },
  },
  {
    id: "clip-samping-melambai",
    name: "Melambai (samping)",
    view: "samping",
    duration: 48,
    markers: [[0, "Mulai"], [24, "Beat"]],
    tracks: {
      root: [[0, 0, 0, 0], [12, 0, -12, 0], [24, 0, 0, 0], [36, 0, -12, 0]],
      dada: [[0, 0, 0, 1], [24, 0, 0, 5]],
      kepala: [[0, 0, 0, -4], [16, 0, 0, 2], [32, 0, 0, -3]],
      lenganAtasDekat: [[0, 0, 0, -146], [24, 0, 0, -138]],
      lenganBawahDekat: [
        [0, 0, 0, -24], [8, 0, 0, 20], [16, 0, 0, -24],
        [24, 0, 0, 20], [32, 0, 0, -24], [40, 0, 0, 20],
      ],
      tanganDekat: [
        [0, 0, 0, -18], [8, 0, 0, 14], [16, 0, 0, -18],
        [24, 0, 0, 14], [32, 0, 0, -18], [40, 0, 0, 14],
      ],
      lenganAtasJauh: [[0, 0, 0, 6], [24, 0, 0, 0]],
      lenganBawahJauh: [[0, 0, 0, -14], [24, 0, 0, -20]],
      tanganJauh: [[0, 0, 0, 4], [24, 0, 0, 4]],
      pahaDekat: [[0, 0, 0, -4], [24, 0, 0, -4]],
      betisDekat: [[0, 0, 0, 7], [24, 0, 0, 7]],
      kakiDekat: [[0, 0, 0, -3], [24, 0, 0, -3]],
      pahaJauh: [[0, 0, 0, 5], [24, 0, 0, 5]],
      betisJauh: [[0, 0, 0, 9], [24, 0, 0, 9]],
      kakiJauh: [[0, 0, 0, -4], [24, 0, 0, -4]],
    },
    face: [
      ["senyum", 10], ["kedip", 4], ["senyum", 10], ["kedip", 4],
      ["kaget", 8], ["kedip", 4], ["lebar", 8],
    ],
    handSwaps: { tanganDekat: [[0, "terbuka"]], tanganJauh: [[0, "terbuka"]] },
  },
  {
    // Walk cycle, 32 frames @24fps = 1.33s (90 langkah/menit).
    // Near contact 0 -> down 4 -> passing 8 -> up 12 -> far contact 16.
    // Stance thigh sweeps -28..+27 almost linearly so the planted foot
    // travels backward relative to the body instead of sliding forward;
    // heel strikes toe-up, foot flat at down, heel rises to toe-off.
    // Swing knee folds to 56deg for clearance. Arms counter-swing
    // against the same-side leg; pelvis/chest counter-rotate; the body
    // rises and falls twice per cycle; the head stays near-stable.
    id: "clip-samping-berjalan",
    name: "Berjalan (samping)",
    view: "samping",
    duration: 32,
    markers: [
      [0, "Kontak dekat"], [4, "Turun"], [8, "Passing"], [12, "Naik"],
      [16, "Kontak jauh"], [20, "Turun"], [24, "Passing"], [28, "Naik"],
    ],
    tracks: {
      root: [
        [0, 3, 5, 0], [4, 1, 13, 0], [8, -2, -5, 0], [12, -3, -11, 0],
        [16, -3, 5, 0], [20, -1, 13, 0], [24, 2, -5, 0], [28, 3, -11, 0],
      ],
      pinggul: [[0, 0, 0, 4], [8, 0, 0, 0], [16, 0, 0, -4], [24, 0, 0, 0]],
      dada: [[0, 0, 0, 2], [8, 0, 0, 5], [16, 0, 0, 8], [24, 0, 0, 5]],
      kepala: [[0, 0, 0, -1], [8, 0, 0, -3], [16, 0, 0, -5], [24, 0, 0, -3]],
      lenganAtasDekat: WALK_LENGAN,
      lenganBawahDekat: WALK_SIKU,
      tanganDekat: WALK_TANGAN,
      lenganAtasJauh: shiftKeys(WALK_LENGAN, 16, 32),
      lenganBawahJauh: shiftKeys(WALK_SIKU, 16, 32),
      tanganJauh: shiftKeys(WALK_TANGAN, 16, 32),
      pahaDekat: WALK_PAHA,
      betisDekat: WALK_BETIS,
      kakiDekat: WALK_KAKI,
      pahaJauh: shiftKeys(WALK_PAHA, 16, 32),
      betisJauh: shiftKeys(WALK_BETIS, 16, 32),
      kakiJauh: shiftKeys(WALK_KAKI, 16, 32),
    },
    face: [["senyum", 12], ["kedip", 3], ["senyum", 14], ["kedip", 3]],
    handSwaps: { tanganDekat: [[0, "terbuka"]], tanganJauh: [[0, "terbuka"]] },
  },
  {
    // Run cycle, 20 frames @24fps = 0.83s. Contact 0 -> absorption 3 ->
    // toe-off 6 -> flight with heel kick 9 -> knee drive 12 -> reach 15
    // -> pre-contact 18; far side half a cycle later. Both feet leave
    // the ground around frames 7-9 and 17-19 (root highest), torso
    // leans forward, elbows stay bent and pump against the legs,
    // landing happens under the body with a bent knee.
    id: "clip-samping-berlari",
    name: "Berlari (samping)",
    view: "samping",
    duration: 20,
    markers: [
      [0, "Mendarat dekat"], [6, "Tolakan"], [9, "Melayang"],
      [10, "Mendarat jauh"], [16, "Tolakan"], [19, "Melayang"],
    ],
    tracks: {
      root: [
        [0, 4, 8, 0], [3, 2, 20, 0], [6, -2, -8, 0], [9, -4, -36, 0],
        [12, 0, -27, 0], [15, 3, -3, 0], [18, 4, 5, 0],
      ],
      pinggul: [[0, 0, 0, 9], [5, 0, 0, 5], [10, 0, 0, 9], [15, 0, 0, 5]],
      dada: [[0, 0, 0, 15], [5, 0, 0, 12], [10, 0, 0, 15], [15, 0, 0, 12]],
      kepala: [[0, 0, 0, -9], [5, 0, 0, -7], [10, 0, 0, -9], [15, 0, 0, -7]],
      lenganAtasDekat: RUN_LENGAN,
      lenganBawahDekat: RUN_SIKU,
      tanganDekat: RUN_TANGAN,
      lenganAtasJauh: shiftKeys(RUN_LENGAN, 10, 20),
      lenganBawahJauh: shiftKeys(RUN_SIKU, 10, 20),
      tanganJauh: shiftKeys(RUN_TANGAN, 10, 20),
      pahaDekat: RUN_PAHA,
      betisDekat: RUN_BETIS,
      kakiDekat: RUN_KAKI,
      pahaJauh: shiftKeys(RUN_PAHA, 10, 20),
      betisJauh: shiftKeys(RUN_BETIS, 10, 20),
      kakiJauh: shiftKeys(RUN_KAKI, 10, 20),
    },
    face: [["semangat", 8], ["kedip", 2], ["semangat", 8], ["kedip", 2]],
    handSwaps: { tanganDekat: [[0, "kepalan"]], tanganJauh: [[0, "kepalan"]] },
  },
  {
    // Side punch: wind back to frame 6 (fist clenched from frame 4),
    // strike lands frame 9 with the arm straight toward facing, holds
    // through 12, recovers by 20. Front leg bent, back leg drives.
    id: "clip-samping-memukul",
    name: "Memukul (samping)",
    view: "samping",
    duration: 36,
    markers: [[6, "Antisipasi"], [9, "Hantaman"], [20, "Pulih"]],
    tracks: {
      root: [
        [0, 0, 0, 0], [6, -20, 8, 0, "linear"], [9, 34, -2, 0, "step"],
        [12, 34, -2, 0], [20, 0, 0, 0], [28, 0, -4, 0],
      ],
      pinggul: [[0, 0, 0, 4], [6, 0, 0, -2, "linear"], [9, 0, 0, 10, "step"], [12, 0, 0, 10], [20, 0, 0, 4]],
      dada: [[0, 0, 0, 6], [6, 0, 0, -4, "linear"], [9, 0, 0, 18, "step"], [12, 0, 0, 18], [20, 0, 0, 6]],
      kepala: [[0, 0, 0, -4], [6, 0, 0, 2, "linear"], [9, 0, 0, -10, "step"], [12, 0, 0, -10], [20, 0, 0, -4]],
      lenganAtasDekat: [[0, 0, 0, -34], [6, 0, 0, 38, "linear"], [9, 0, 0, -86, "step"], [12, 0, 0, -86], [20, 0, 0, -34]],
      lenganBawahDekat: [[0, 0, 0, -96], [6, 0, 0, -128, "linear"], [9, 0, 0, 2, "step"], [12, 0, 0, 2], [20, 0, 0, -96]],
      tanganDekat: [[0, 0, 0, -10], [6, 0, 0, -20, "linear"], [9, 0, 0, 0, "step"], [12, 0, 0, 0], [20, 0, 0, -10]],
      lenganAtasJauh: [[0, 0, 0, -20], [6, 0, 0, -30, "linear"], [9, 0, 0, 14, "step"], [12, 0, 0, 14], [20, 0, 0, -20]],
      lenganBawahJauh: [[0, 0, 0, -104], [6, 0, 0, -116, "linear"], [9, 0, 0, -88, "step"], [12, 0, 0, -88], [20, 0, 0, -104]],
      tanganJauh: [[0, 0, 0, -8], [9, 0, 0, -4, "step"], [12, 0, 0, -4], [20, 0, 0, -8]],
      pahaDekat: [[0, 0, 0, -24], [6, 0, 0, -28, "linear"], [9, 0, 0, -32, "step"], [12, 0, 0, -32], [20, 0, 0, -24]],
      betisDekat: [[0, 0, 0, 34], [6, 0, 0, 40, "linear"], [9, 0, 0, 42, "step"], [12, 0, 0, 42], [20, 0, 0, 34]],
      kakiDekat: [[0, 0, 0, -6], [9, 0, 0, -8, "step"], [12, 0, 0, -8], [20, 0, 0, -6]],
      pahaJauh: [[0, 0, 0, 24], [6, 0, 0, 20, "linear"], [9, 0, 0, 30, "step"], [12, 0, 0, 30], [20, 0, 0, 24]],
      betisJauh: [[0, 0, 0, 10], [6, 0, 0, 14, "linear"], [9, 0, 0, 6, "step"], [12, 0, 0, 6], [20, 0, 0, 10]],
      kakiJauh: [[0, 0, 0, 22], [9, 0, 0, 28, "step"], [12, 0, 0, 28], [20, 0, 0, 22]],
    },
    face: [["senyum", 6], ["semangat", 3], ["kaget", 4], ["lebar", 8], ["senyum", 12], ["kedip", 3]],
    handSwaps: {
      tanganDekat: [[0, "terbuka"], [4, "kepalan"], [24, "terbuka"]],
      tanganJauh: [[0, "terbuka"], [4, "kepalan"], [24, "terbuka"]],
    },
  },
  {
    // Side jump: crouch 8 (knees folded, arms back), launch stretch 12,
    // tucked peak 20, fall 26, bent landing 32, standing by 40.
    id: "clip-samping-melompat",
    name: "Melompat (samping)",
    view: "samping",
    duration: 48,
    markers: [[8, "Jongkok"], [20, "Puncak"], [32, "Mendarat"]],
    tracks: {
      root: [
        [0, 0, 0, 0], [8, -6, 56, 0, "linear"], [12, 4, -34, 0],
        [20, 10, -116, 0], [26, 12, -66, 0, "linear"], [32, 14, 50, 0], [40, 14, 0, 0],
      ],
      pinggul: [[0, 0, 0, 4], [8, 0, 0, 12], [12, 0, 0, 2], [20, 0, 0, 8], [32, 0, 0, 12], [40, 0, 0, 4]],
      dada: [[0, 0, 0, 4], [8, 0, 0, 16], [12, 0, 0, 0], [20, 0, 0, 6], [26, 0, 0, 10], [32, 0, 0, 16], [40, 0, 0, 4]],
      kepala: [[0, 0, 0, -3], [8, 0, 0, -9], [12, 0, 0, 1], [20, 0, 0, -3], [32, 0, 0, -9], [40, 0, 0, -3]],
      lenganAtasDekat: [[0, 0, 0, 2], [8, 0, 0, 36], [12, 0, 0, -150], [20, 0, 0, -134], [26, 0, 0, -84], [32, 0, 0, -36], [40, 0, 0, 2]],
      lenganBawahDekat: [[0, 0, 0, -12], [8, 0, 0, -6], [12, 0, 0, -22], [20, 0, 0, -30], [26, 0, 0, -34], [32, 0, 0, -24], [40, 0, 0, -12]],
      tanganDekat: [[0, 0, 0, 4], [8, 0, 0, 12], [12, 0, 0, -20], [20, 0, 0, -14], [32, 0, 0, -6], [40, 0, 0, 4]],
      lenganAtasJauh: [[0, 0, 0, 5], [8, 0, 0, 40], [12, 0, 0, -142], [20, 0, 0, -126], [26, 0, 0, -78], [32, 0, 0, -30], [40, 0, 0, 5]],
      lenganBawahJauh: [[0, 0, 0, -10], [8, 0, 0, -4], [12, 0, 0, -18], [20, 0, 0, -26], [26, 0, 0, -30], [32, 0, 0, -20], [40, 0, 0, -10]],
      tanganJauh: [[0, 0, 0, 4], [12, 0, 0, -16], [20, 0, 0, -10], [40, 0, 0, 4]],
      pahaDekat: [[0, 0, 0, -3], [8, 0, 0, -38], [12, 0, 0, 8], [20, 0, 0, -28], [26, 0, 0, -18], [32, 0, 0, -36], [40, 0, 0, -3]],
      betisDekat: [[0, 0, 0, 6], [8, 0, 0, 72], [12, 0, 0, 8], [20, 0, 0, 58], [26, 0, 0, 34], [32, 0, 0, 68], [40, 0, 0, 6]],
      kakiDekat: [[0, 0, 0, -3], [8, 0, 0, -24], [12, 0, 0, 38], [20, 0, 0, 10], [26, 0, 0, -8], [32, 0, 0, -22], [40, 0, 0, -3]],
      pahaJauh: [[0, 0, 0, 4], [8, 0, 0, -32], [12, 0, 0, 14], [20, 0, 0, -20], [26, 0, 0, -12], [32, 0, 0, -30], [40, 0, 0, 4]],
      betisJauh: [[0, 0, 0, 8], [8, 0, 0, 66], [12, 0, 0, 12], [20, 0, 0, 64], [26, 0, 0, 40], [32, 0, 0, 62], [40, 0, 0, 8]],
      kakiJauh: [[0, 0, 0, -4], [8, 0, 0, -20], [12, 0, 0, 40], [20, 0, 0, 14], [26, 0, 0, -6], [32, 0, 0, -18], [40, 0, 0, -4]],
    },
    face: [["senyum", 8], ["semangat", 4], ["kaget", 9], ["lebar", 12], ["senyum", 12], ["kedip", 3]],
    handSwaps: { tanganDekat: [[0, "terbuka"]], tanganJauh: [[0, "terbuka"]] },
  },
];

export const ALL_PRESET_CLIPS: PresetClipSpec[] = [...PRESET_CLIPS, ...SIDE_PRESET_CLIPS];

export interface HandSwapTarget {
  slotId: string;
  terbukaAssetId: string;
  kepalanAssetId: string;
}

export interface BuildPresetOptions {
  faceSlotId?: string | null;
  faceAssetIds?: Partial<Record<FaceRole, string>>;
  scale?: number;
  clipId?: string;
  clipName?: string;
  /** Hand slot + open/fist assets per hand bone role, for timed swaps. */
  handTargets?: Partial<Record<BoneRole, HandSwapTarget>>;
}

/** Build a preset clip on a set of role-mapped bones. */
export function buildPresetClip(
  spec: PresetClipSpec,
  bonesByRole: Partial<Record<BoneRole, Bone>>,
  options: BuildPresetOptions = {},
): Clip {
  const scale = options.scale ?? 1;
  const tracks: BoneTrack[] = [];
  for (const [role, keys] of Object.entries(spec.tracks) as [BoneRole, PresetKey[]][]) {
    const bone = bonesByRole[role];
    if (!bone) continue;
    tracks.push({
      boneId: bone.id,
      keys: keys.map(([frame, dx, dy, rot, interp]) =>
        key(
          frame,
          bone.restX + dx * scale,
          bone.restY + dy * scale,
          bone.restRotation + rot,
          interp ?? "smooth",
        ),
      ),
    });
  }
  const clip: Clip = {
    id: options.clipId ?? spec.id,
    name: options.clipName ?? spec.name,
    duration: spec.duration,
    loop: true,
    markers: spec.markers.map(([frame, label]) => ({ id: uid("mark"), frame, label })),
    tracks,
  };
  const faceFrames: SeqFrame[] = [];
  for (const [expression, duration] of spec.face) {
    const assetId = options.faceAssetIds?.[expression];
    if (!assetId) {
      faceFrames.length = 0;
      break;
    }
    faceFrames.push({ id: uid("frm"), assetId, duration });
  }
  if (options.faceSlotId && faceFrames.length > 0) {
    clip.sequenceOverrides = { [options.faceSlotId]: faceFrames };
  }
  if (spec.handSwaps && options.handTargets) {
    const swaps: Record<string, AttachmentSwap[]> = {};
    for (const [role, keys] of Object.entries(spec.handSwaps) as [
      BoneRole,
      [number, HandVariant][],
    ][]) {
      const target = options.handTargets[role];
      if (!target) continue;
      swaps[target.slotId] = keys.map(([frame, variant]) => ({
        frame,
        assetId: variant === "kepalan" ? target.kepalanAssetId : target.terbukaAssetId,
      }));
    }
    if (Object.keys(swaps).length > 0) clip.attachmentSwaps = swaps;
  }
  return clip;
}

const HAND_PROCEDURAL: Partial<Record<BoneRole, { terbuka: string; kepalan: string }>> = {
  tanganKanan: { terbuka: "handOpen", kepalan: "handFist" },
  tanganKiri: { terbuka: "handOpen", kepalan: "handFist" },
  tanganDekat: { terbuka: "sideHandOpen", kepalan: "sideHandFist" },
  tanganJauh: { terbuka: "sideHandOpenFar", kepalan: "sideHandFistFar" },
};

/**
 * Find hand swap targets in a document: the sprite slot attached to each
 * hand bone, plus open/fist assets. Sample rigs carry procedural hand
 * assets; user rigs fall back to assets named like "…kepalan/fist…" for
 * the fist and the slot's own image for the open hand.
 */
export function handSwapTargets(
  doc: ProjectDoc,
  roles: Partial<Record<BoneRole, Bone>>,
): Partial<Record<BoneRole, HandSwapTarget>> {
  const targets: Partial<Record<BoneRole, HandSwapTarget>> = {};
  for (const [role, procedural] of Object.entries(HAND_PROCEDURAL) as [
    BoneRole,
    { terbuka: string; kepalan: string },
  ][]) {
    const bone = roles[role];
    if (!bone) continue;
    const slot = doc.slots.find(
      (s) => s.boneId === bone.id && s.attachment.kind === "sprite",
    );
    if (!slot || slot.attachment.kind !== "sprite") continue;
    const openAsset =
      doc.assets.find((a) => a.proceduralId === procedural.terbuka) ??
      doc.assets.find((a) => a.id === (slot.attachment as { assetId: string }).assetId);
    const fistAsset =
      doc.assets.find((a) => a.proceduralId === procedural.kepalan) ??
      doc.assets.find((a) => /(kepalan|fist|mengepal)/i.test(a.name));
    if (openAsset && fistAsset) {
      targets[role] = {
        slotId: slot.id,
        terbukaAssetId: openAsset.id,
        kepalanAssetId: fistAsset.id,
      };
    }
  }
  return targets;
}

/** Face asset ids for a preset view, from procedural sample assets. */
export function faceAssetIdsFor(
  doc: ProjectDoc,
  view: "depan" | "samping",
): Partial<Record<FaceRole, string>> {
  const prefix = view === "samping" ? "faceSide" : "face";
  const ids: Partial<Record<FaceRole, string>> = {};
  const names: Record<FaceRole, string> = {
    senyum: "Senyum",
    kedip: "Kedip",
    kaget: "Kaget",
    lebar: "Lebar",
    semangat: "Semangat",
  };
  for (const [role, suffix] of Object.entries(names) as [FaceRole, string][]) {
    const asset = doc.assets.find((a) => a.proceduralId === `${prefix}${suffix}`);
    if (asset) ids[role] = asset.id;
  }
  return ids;
}

const ROLE_PATTERNS: [BoneRole, (name: string) => boolean][] = [
  // Side-view roles first: "Kaki dekat" must not be eaten by front patterns.
  ["lenganAtasDekat", (n) => /(lengan atas|upper ?arm)/.test(n) && /(dekat|near)/.test(n)],
  ["lenganBawahDekat", (n) => /(lengan bawah|fore ?arm)/.test(n) && /(dekat|near)/.test(n)],
  ["tanganDekat", (n) => /(tangan|hand)/.test(n) && /(dekat|near)/.test(n)],
  ["lenganAtasJauh", (n) => /(lengan atas|upper ?arm)/.test(n) && /(jauh|far)/.test(n)],
  ["lenganBawahJauh", (n) => /(lengan bawah|fore ?arm)/.test(n) && /(jauh|far)/.test(n)],
  ["tanganJauh", (n) => /(tangan|hand)/.test(n) && /(jauh|far)/.test(n)],
  ["pahaDekat", (n) => /(paha|thigh)/.test(n) && /(dekat|near)/.test(n)],
  ["betisDekat", (n) => /(betis|shin|calf)/.test(n) && /(dekat|near)/.test(n)],
  ["kakiDekat", (n) => /(kaki|foot)/.test(n) && /(dekat|near)/.test(n)],
  ["pahaJauh", (n) => /(paha|thigh)/.test(n) && /(jauh|far)/.test(n)],
  ["betisJauh", (n) => /(betis|shin|calf)/.test(n) && /(jauh|far)/.test(n)],
  ["kakiJauh", (n) => /(kaki|foot)/.test(n) && /(jauh|far)/.test(n)],
  ["lenganAtasKanan", (n) => /(lengan atas|upper ?arm|arm ?upper)/.test(n) && /(kanan|right)/.test(n)],
  ["lenganBawahKanan", (n) => /(lengan bawah|fore ?arm)/.test(n) && /(kanan|right)/.test(n)],
  ["tanganKanan", (n) => /(tangan|hand)/.test(n) && /(kanan|right)/.test(n)],
  ["lenganAtasKiri", (n) => /(lengan atas|upper ?arm|arm ?upper)/.test(n) && /(kiri|left)/.test(n)],
  ["lenganBawahKiri", (n) => /(lengan bawah|fore ?arm)/.test(n) && /(kiri|left)/.test(n)],
  ["tanganKiri", (n) => /(tangan|hand)/.test(n) && /(kiri|left)/.test(n)],
  ["kakiKanan", (n) => /(kaki|leg)/.test(n) && /(kanan|right)/.test(n)],
  ["kakiKiri", (n) => /(kaki|leg)/.test(n) && /(kiri|left)/.test(n)],
  ["pinggul", (n) => /(pinggul|hips|pelvis)/.test(n)],
  ["dada", (n) => /(dada|chest|torso|badan|body)/.test(n)],
  ["kepala", (n) => /(kepala|head)/.test(n)],
  ["root", (n) => /(root|akar)/.test(n)],
];

/**
 * Match a document's bones to preset roles. Explicit `presetRoles`
 * (written by rig building/completion) win first; name patterns fill
 * the rest for older/user-named rigs. One bone may serve several roles
 * across views, so a front leg mapped to a side thigh is not hidden by
 * its original name.
 */
export function matchBoneRoles(doc: ProjectDoc): {
  roles: Partial<Record<BoneRole, Bone>>;
  missing: BoneRole[];
} {
  const roles: Partial<Record<BoneRole, Bone>> = {};
  for (const bone of doc.bones) {
    for (const role of bone.presetRoles ?? []) {
      if (!roles[role]) roles[role] = bone;
    }
  }
  for (const [role, test] of ROLE_PATTERNS) {
    if (roles[role]) continue;
    const bone = doc.bones.find((b) => test(b.name.trim().toLowerCase()));
    if (bone) roles[role] = bone;
  }
  if (!roles.root) {
    const rootBone = doc.bones.find((b) => b.parentId === null);
    if (rootBone) roles.root = rootBone;
  }
  const missing = (Object.keys(BONE_ROLE_LABELS) as BoneRole[]).filter(
    (role) => !roles[role],
  );
  return { roles, missing };
}

export interface PresetCompatibility {
  compatible: boolean;
  /** Bones without which the preset cannot be applied at all. */
  missingEssential: BoneRole[];
  /** Track bones that would be skipped (forearm/hand/foot etc.). */
  missingTracks: BoneRole[];
  roles: Partial<Record<BoneRole, Bone>>;
}

function presetEssentialRoles(view: PresetClipSpec["view"]): BoneRole[] {
  return view === "samping"
    ? [
        "root", "pinggul", "dada", "kepala",
        "lenganAtasDekat", "lenganAtasJauh",
        "pahaDekat", "betisDekat", "pahaJauh", "betisJauh",
      ]
    : [
        "root", "pinggul", "dada", "kepala",
        "lenganAtasKanan", "lenganAtasKiri", "kakiKanan", "kakiKiri",
      ];
}

/** Which bones a preset needs that this rig does not have yet. */
export function presetCompatibility(
  doc: ProjectDoc,
  spec: PresetClipSpec,
): PresetCompatibility {
  const { roles, missing } = matchBoneRoles(doc);
  const missingEssential = presetEssentialRoles(spec.view).filter((role) =>
    missing.includes(role),
  );
  const missingTracks = (Object.keys(spec.tracks) as BoneRole[]).filter(
    (role) => missing.includes(role),
  );
  return {
    compatible: missingEssential.length === 0,
    missingEssential,
    missingTracks,
    roles,
  };
}

export interface ApplyPresetResult {
  clip: Clip | null;
  /** Indonesian explanation when the rig cannot take the preset, or notes. */
  message: string;
}

/**
 * Add a preset clip to a user rig (mutates the draft). Front presets
 * need the front core bones by name; side presets need the near/far
 * core bones (paha+betis both sides, upper arms both sides). Missing
 * forearm/hand/foot bones only skip their tracks. Face and hand-swap
 * overrides are added only when matching assets are present.
 */
export function applyPresetClip(draft: ProjectDoc, spec: PresetClipSpec): ApplyPresetResult {
  const { roles, missingEssential } = presetCompatibility(draft, spec);
  const { missing } = matchBoneRoles(draft);
  if (missingEssential.length > 0) {
    return {
      clip: null,
      message: `Rig ini belum punya bone ${missingEssential
        .map((r) => `"${BONE_ROLE_LABELS[r]}"`)
        .join(", ")} untuk clip preset ${spec.view === "samping" ? "Samping" : "Depan"}. Klik "Lengkapi rig ${spec.view} & terapkan" — bone yang kurang dibuat/dipetakan dari rig yang ada tanpa menghapus aset, slot, atau clip, lalu preset langsung diterapkan.`,
    };
  }
  const faceSlot = draft.slots.find((s) => s.attachment.kind === "sequence") ?? null;
  const taken = new Set(draft.clips.map((c) => c.name));
  let name = spec.name;
  for (let i = 2; taken.has(name); i += 1) name = `${spec.name} ${i}`;
  const scale = Math.min(draft.width, draft.height) / 1024;
  const handTargets = handSwapTargets(draft, roles);
  const clip = buildPresetClip(spec, roles, {
    faceSlotId: faceSlot?.id ?? null,
    faceAssetIds: faceAssetIdsFor(draft, spec.view),
    scale,
    clipId: uid("clip"),
    clipName: name,
    handTargets,
  });
  draft.clips.push(clip);
  draft.activeClipId = clip.id;
  const notes: string[] = [];
  const relevant = Object.keys(spec.tracks) as BoneRole[];
  const skipped = relevant.filter((role) => missing.includes(role));
  if (skipped.length > 0) {
    notes.push(
      `track ${skipped.map((r) => BONE_ROLE_LABELS[r]).join(", ")} dilewati karena bone-nya tidak ada`,
    );
  }
  if (!clip.sequenceOverrides) {
    notes.push(
      `ekspresi wajah preset ${spec.view === "samping" ? "Samping" : "Depan"} tidak diterapkan karena slot urutan wajah/aset wajah ${spec.view} contoh tidak ada di proyek ini (wajah yang ada tetap dipakai)`,
    );
  }
  if (spec.handSwaps && !clip.attachmentSwaps) {
    notes.push("pergantian tangan terbuka/kepalan tidak diterapkan karena slot tangan/aset kepalan tidak ditemukan (beri nama aset kepalanmu mengandung kata \"kepalan\")");
  }
  return {
    clip,
    message: `Clip preset "${name}" ditambahkan dan dibuka.${notes.length ? ` Catatan: ${notes.join("; ")}.` : ""}`,
  };
}


/**
 * Add any missing preset clips to a stored sample document (mutates the
 * draft, returns true when something changed). Existing clips — including
 * user edits to Melambai — are preserved; only absent presets are added,
 * built from the document's current bones. Preset clips are ordered first
 * in library order, user clips after.
 */
export function ensurePresetClips(draft: ProjectDoc): boolean {
  const missing = PRESET_CLIPS.filter(
    (spec) => !draft.clips.some((c) => c.id === spec.id),
  );
  if (missing.length === 0) return false;
  const { roles, missing: missingRoles } = matchBoneRoles(draft);
  const essential: BoneRole[] = [
    "root", "pinggul", "dada", "kepala",
    "lenganAtasKanan", "lenganAtasKiri", "kakiKanan", "kakiKiri",
  ];
  if (essential.some((role) => missingRoles.includes(role))) return false;
  if (!draft.assets.some((a) => a.proceduralId === "faceSemangat")) {
    draft.assets.push(
      proceduralAsset("aset-wajah-semangat", "Wajah semangat", "faceSemangat"),
    );
  }
  const faceSlot = draft.slots.find((s) => s.attachment.kind === "sequence") ?? null;
  const scale = Math.min(draft.width, draft.height) / 1024;
  for (const spec of missing) {
    draft.clips.push(
      buildPresetClip(spec, roles, {
        faceSlotId: faceSlot?.id ?? null,
        faceAssetIds: faceAssetIdsFor(draft, "depan"),
        scale,
        handTargets: handSwapTargets(draft, roles),
      }),
    );
  }
  const order = new Map(PRESET_CLIPS.map((spec, i) => [spec.id, i]));
  draft.clips.sort(
    (a, b) =>
      (order.get(a.id) ?? PRESET_CLIPS.length) -
      (order.get(b.id) ?? PRESET_CLIPS.length),
  );
  return true;
}

/**
 * One-time upgrade of the stored front sample's generated artwork and rig
 * metadata to sampleVersion 4. Existing clip tracks are preserved so saved
 * keyframes and interpolation choices are never overwritten. Other projects
 * are untouched.
 */
export function refreshSampleAssets(draft: ProjectDoc): boolean {
  const staleSize = draft.assets.some((a) => {
    if (a.kind !== "procedural" || !a.proceduralId) return false;
    const size = PROCEDURAL_SIZES[a.proceduralId];
    return size !== undefined && (a.width !== size.width || a.height !== size.height);
  });
  const staleVersion = (draft.sampleVersion ?? 0) < 4;
  if (!staleSize && !staleVersion) return false;
  for (const asset of draft.assets) {
    if (asset.kind !== "procedural" || !asset.proceduralId) continue;
    const size = PROCEDURAL_SIZES[asset.proceduralId];
    if (size) {
      asset.width = size.width;
      asset.height = size.height;
    }
  }
  draft.sampleVersion = 4;
  draft.facing = draft.facing ?? "depan";
  draft.flipX = draft.flipX ?? false;
  const scale = Math.min(draft.width, draft.height) / 1024;

  // Hand assets (open fingered hand + fist) if not present yet.
  if (!draft.assets.some((a) => a.proceduralId === "handOpen")) {
    draft.assets.push(
      proceduralAsset("aset-tangan-terbuka", "Tangan terbuka berjari (contoh)", "handOpen"),
    );
  }
  if (!draft.assets.some((a) => a.proceduralId === "handFist")) {
    draft.assets.push(
      proceduralAsset("aset-tangan-kepalan", "Tangan kepalan (contoh)", "handFist"),
    );
  }
  const openAsset = draft.assets.find((a) => a.proceduralId === "handOpen");

  // Hand bones + slots under each forearm, if missing.
  const handDefs = [
    {
      boneId: "bone-tangan-kanan", name: "Tangan kanan",
      parentId: "bone-lengan-bawah-kanan", slotId: "slot-tangan-kanan",
      slotName: "Tangan kanan (terbuka/kepalan)", z: 10, mirror: 1,
    },
    {
      boneId: "bone-tangan-kiri", name: "Tangan kiri",
      parentId: "bone-lengan-bawah-kiri", slotId: "slot-tangan-kiri",
      slotName: "Tangan kiri (terbuka/kepalan)", z: 5, mirror: -1,
    },
  ] as const;
  for (const def of handDefs) {
    const parent = draft.bones.find((b) => b.id === def.parentId);
    if (!parent || !openAsset) continue;
    if (!draft.bones.some((b) => b.id === def.boneId)) {
      draft.bones.push({
        id: def.boneId,
        name: def.name,
        parentId: def.parentId,
        restX: 0,
        restY: 132 * scale,
        restRotation: 0,
        length: 90 * scale,
      });
    }
    if (!draft.slots.some((s) => s.id === def.slotId)) {
      draft.slots.push({
        id: def.slotId,
        name: def.slotName,
        boneId: def.boneId,
        visible: true,
        locked: false,
        z: def.z,
        x: 0,
        y: 0,
        rotation: 0,
        scaleX: def.mirror * scale,
        scaleY: scale,
        opacity: 1,
        pivotX: 0.5,
        pivotY: 0.14,
        attachment: { kind: "sprite", assetId: openAsset.id },
      });
    }
  }

  const pivots: Record<string, { pivotY: number; scaleX?: number }> = {
    "slot-kaki-kiri": { pivotY: 0.065, scaleX: -1 },
    "slot-kaki-kanan": { pivotY: 0.065 },
    "slot-lengan-atas-kiri": { pivotY: 0.094 },
    "slot-lengan-bawah-kiri": { pivotY: 0.102, scaleX: -1 },
    "slot-lengan-atas-kanan": { pivotY: 0.094 },
    "slot-lengan-bawah-kanan": { pivotY: 0.102 },
  };
  for (const slot of draft.slots) {
    const pivot = pivots[slot.id];
    if (pivot) {
      slot.pivotY = pivot.pivotY;
      if (pivot.scaleX !== undefined) {
        slot.scaleX = pivot.scaleX * Math.abs(slot.scaleX || 1);
      }
    }
    if (slot.id === "slot-wajah") slot.y = -10 * scale;
  }
  return true;
}

/** Scale a 1024-stage sample design into the requested canvas, centred. */
function scaleSampleDoc(doc: ProjectDoc): ProjectDoc {
  const { width, height } = doc;
  const s = Math.min(width, height) / 1024;
  if (Math.abs(s - 1) <= 0.001 && width === 1024 && height === 1024) return doc;
  const offsetX = (width - 1024 * s) / 2;
  const offsetY = (height - 1024 * s) / 2;
  for (const bone of doc.bones) {
    if (bone.parentId === null) {
      bone.restX = bone.restX * s + offsetX;
      bone.restY = bone.restY * s + offsetY;
    } else {
      bone.restX *= s;
      bone.restY *= s;
    }
    bone.length *= s;
  }
  for (const sl of doc.slots) {
    sl.x *= s;
    sl.y *= s;
    sl.scaleX *= s;
    sl.scaleY *= s;
  }
  for (const presetClip of doc.clips) {
    for (const track of presetClip.tracks) {
      const bone = doc.bones.find((b) => b.id === track.boneId);
      for (const k of track.keys) {
        if (bone && bone.parentId === null) {
          k.x = k.x * s + offsetX;
          k.y = k.y * s + offsetY;
        } else {
          k.x *= s;
          k.y *= s;
        }
      }
    }
  }
  return doc;
}

/**
 * Built-in hybrid sample: cut-out body parts on a bone hierarchy plus a
 * frame-by-frame face sequence, with the preset clip library (Diam,
 * Melambai, Berjalan, Berlari, Memukul, Melompat). Designed on a
 * 1024x1024 stage, then scaled/centered into the requested canvas.
 */
export function sampleDoc(width: number, height: number, fps: number, name: string): ProjectDoc {
  const assets: Asset[] = [
    proceduralAsset("aset-badan", "Badan (contoh)", "torso"),
    proceduralAsset("aset-kepala", "Kepala (contoh)", "head"),
    proceduralAsset("aset-lengan-atas", "Lengan atas (contoh)", "armUpper"),
    proceduralAsset("aset-lengan-bawah", "Lengan bawah (contoh)", "armFore"),
    proceduralAsset("aset-tangan-terbuka", "Tangan terbuka berjari (contoh)", "handOpen"),
    proceduralAsset("aset-tangan-kepalan", "Tangan kepalan (contoh)", "handFist"),
    proceduralAsset("aset-kaki", "Kaki (contoh)", "leg"),
    proceduralAsset("aset-wajah-senyum", "Wajah senyum", "faceSenyum"),
    proceduralAsset("aset-wajah-kedip", "Wajah kedip", "faceKedip"),
    proceduralAsset("aset-wajah-kaget", "Wajah kaget", "faceKaget"),
    proceduralAsset("aset-wajah-lebar", "Wajah senyum lebar", "faceLebar"),
    proceduralAsset("aset-wajah-semangat", "Wajah semangat", "faceSemangat"),
  ];

  const bones: Bone[] = [
    { id: "bone-root", name: "Root", parentId: null, restX: 512, restY: 884, restRotation: 0, length: 60 },
    { id: "bone-pinggul", name: "Pinggul", parentId: "bone-root", restX: 0, restY: -264, restRotation: 0, length: 90 },
    { id: "bone-dada", name: "Dada", parentId: "bone-pinggul", restX: 0, restY: -170, restRotation: 0, length: 110 },
    { id: "bone-kepala", name: "Kepala", parentId: "bone-dada", restX: 0, restY: -148, restRotation: 0, length: 90 },
    { id: "bone-lengan-atas-kanan", name: "Lengan atas kanan", parentId: "bone-dada", restX: 122, restY: -112, restRotation: -24, length: 170 },
    { id: "bone-lengan-bawah-kanan", name: "Lengan bawah kanan", parentId: "bone-lengan-atas-kanan", restX: 0, restY: 168, restRotation: -8, length: 150 },
    { id: "bone-lengan-atas-kiri", name: "Lengan atas kiri", parentId: "bone-dada", restX: -122, restY: -112, restRotation: 16, length: 170 },
    { id: "bone-lengan-bawah-kiri", name: "Lengan bawah kiri", parentId: "bone-lengan-atas-kiri", restX: 0, restY: 168, restRotation: 6, length: 150 },
    { id: "bone-tangan-kanan", name: "Tangan kanan", parentId: "bone-lengan-bawah-kanan", restX: 0, restY: 132, restRotation: 0, length: 90 },
    { id: "bone-tangan-kiri", name: "Tangan kiri", parentId: "bone-lengan-bawah-kiri", restX: 0, restY: 132, restRotation: 0, length: 90 },
    { id: "bone-kaki-kanan", name: "Kaki kanan", parentId: "bone-pinggul", restX: 72, restY: 6, restRotation: -5, length: 230 },
    { id: "bone-kaki-kiri", name: "Kaki kiri", parentId: "bone-pinggul", restX: -72, restY: 6, restRotation: 5, length: 230 },
  ];

  const slot = (
    partial: Partial<Slot> & Pick<Slot, "id" | "name" | "boneId" | "z" | "attachment">,
  ): Slot => ({
    visible: true,
    locked: false,
    x: 0,
    y: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    pivotX: 0.5,
    pivotY: 0.5,
    ...partial,
  });

  const slots: Slot[] = [
    slot({ id: "slot-kaki-kiri", name: "Kaki kiri", boneId: "bone-kaki-kiri", z: 1, pivotY: 0.065, scaleX: -1, attachment: { kind: "sprite", assetId: "aset-kaki" } }),
    slot({ id: "slot-kaki-kanan", name: "Kaki kanan", boneId: "bone-kaki-kanan", z: 2, pivotY: 0.065, attachment: { kind: "sprite", assetId: "aset-kaki" } }),
    slot({ id: "slot-lengan-atas-kiri", name: "Lengan atas kiri", boneId: "bone-lengan-atas-kiri", z: 3, pivotY: 0.094, attachment: { kind: "sprite", assetId: "aset-lengan-atas" } }),
    slot({ id: "slot-lengan-bawah-kiri", name: "Lengan bawah kiri", boneId: "bone-lengan-bawah-kiri", z: 4, pivotY: 0.102, scaleX: -1, attachment: { kind: "sprite", assetId: "aset-lengan-bawah" } }),
    slot({ id: "slot-tangan-kiri", name: "Tangan kiri (terbuka/kepalan)", boneId: "bone-tangan-kiri", z: 5, pivotY: 0.14, scaleX: -1, attachment: { kind: "sprite", assetId: "aset-tangan-terbuka" } }),
    slot({ id: "slot-badan", name: "Badan", boneId: "bone-dada", z: 6, y: 44, attachment: { kind: "sprite", assetId: "aset-badan" } }),
    slot({ id: "slot-kepala", name: "Kepala", boneId: "bone-kepala", z: 7, y: -12, attachment: { kind: "sprite", assetId: "aset-kepala" } }),
    slot({
      id: "slot-wajah",
      name: "Wajah (frame per frame)",
      boneId: "bone-kepala",
      z: 8,
      y: -10,
      attachment: {
        kind: "sequence",
        loop: true,
        frames: [
          { id: uid("frm"), assetId: "aset-wajah-senyum", duration: 10 },
          { id: uid("frm"), assetId: "aset-wajah-kedip", duration: 4 },
          { id: uid("frm"), assetId: "aset-wajah-senyum", duration: 10 },
          { id: uid("frm"), assetId: "aset-wajah-kedip", duration: 4 },
          { id: uid("frm"), assetId: "aset-wajah-kaget", duration: 8 },
          { id: uid("frm"), assetId: "aset-wajah-kedip", duration: 4 },
          { id: uid("frm"), assetId: "aset-wajah-lebar", duration: 8 },
        ],
      },
    }),
    slot({ id: "slot-lengan-atas-kanan", name: "Lengan atas kanan", boneId: "bone-lengan-atas-kanan", z: 9, pivotY: 0.094, attachment: { kind: "sprite", assetId: "aset-lengan-atas" } }),
    slot({ id: "slot-lengan-bawah-kanan", name: "Lengan bawah kanan", boneId: "bone-lengan-bawah-kanan", z: 10, pivotY: 0.102, attachment: { kind: "sprite", assetId: "aset-lengan-bawah" } }),
    slot({ id: "slot-tangan-kanan", name: "Tangan kanan (terbuka/kepalan)", boneId: "bone-tangan-kanan", z: 11, pivotY: 0.14, attachment: { kind: "sprite", assetId: "aset-tangan-terbuka" } }),
  ];

  const bonesByRole: Partial<Record<BoneRole, Bone>> = {};
  for (const bone of bones) {
    const role = (Object.entries(BONE_ROLE_LABELS) as [BoneRole, string][]).find(
      ([, label]) => label === bone.name,
    )?.[0];
    if (role) {
      bonesByRole[role] = bone;
      bone.presetRoles = [role];
    }
  }
  const faceAssetIds: Record<FaceRole, string> = {
    senyum: "aset-wajah-senyum",
    kedip: "aset-wajah-kedip",
    kaget: "aset-wajah-kaget",
    lebar: "aset-wajah-lebar",
    semangat: "aset-wajah-semangat",
  };
  const docDraft: ProjectDoc = {
    schemaVersion: 1, name, width, height, fps, background: null,
    assets, bones, slots, clips: [], activeClipId: "clip-melambai",
  };
  const clips = PRESET_CLIPS.map((spec) =>
    buildPresetClip(spec, bonesByRole, {
      faceSlotId: "slot-wajah",
      faceAssetIds,
      handTargets: handSwapTargets(docDraft, bonesByRole),
    }),
  );

  const doc: ProjectDoc = {
    schemaVersion: 1,
    name,
    width,
    height,
    fps,
    background: null,
    assets,
    bones,
    slots,
    clips,
    activeClipId: "clip-melambai",
    flipX: false,
    facing: "depan",
    sampleVersion: 4,
  };

  return scaleSampleDoc(doc);
}

/**
 * Built-in side-view sample: profile character facing RIGHT with near
 * (dekat) and far (jauh, darker/behind) limbs, full joints — shoulder,
 * elbow, wrist; hip, knee, ankle — fingered open/fist hands, and a
 * frame-by-frame profile face. Walk/run presets are real side gait
 * cycles. Flip (doc.flipX) mirrors it to face left. Designed on a
 * 1024x1024 stage, then scaled/centred into the requested canvas.
 */
export function sideSampleDoc(
  width: number, height: number, fps: number, name: string,
): ProjectDoc {
  const assets: Asset[] = [
    proceduralAsset("aset-samping-badan", "Badan samping (contoh)", "sideTorso"),
    proceduralAsset("aset-samping-kepala", "Kepala samping (contoh)", "sideHead"),
    proceduralAsset("aset-samping-lengan-atas-dekat", "Lengan atas dekat (contoh)", "sideArmUpper"),
    proceduralAsset("aset-samping-lengan-bawah-dekat", "Lengan bawah dekat (contoh)", "sideArmFore"),
    proceduralAsset("aset-samping-tangan-dekat", "Tangan dekat terbuka berjari (contoh)", "sideHandOpen"),
    proceduralAsset("aset-samping-kepalan-dekat", "Tangan dekat kepalan (contoh)", "sideHandFist"),
    proceduralAsset("aset-samping-lengan-atas-jauh", "Lengan atas jauh (contoh)", "sideArmUpperFar"),
    proceduralAsset("aset-samping-lengan-bawah-jauh", "Lengan bawah jauh (contoh)", "sideArmForeFar"),
    proceduralAsset("aset-samping-tangan-jauh", "Tangan jauh terbuka berjari (contoh)", "sideHandOpenFar"),
    proceduralAsset("aset-samping-kepalan-jauh", "Tangan jauh kepalan (contoh)", "sideHandFistFar"),
    proceduralAsset("aset-samping-paha-dekat", "Paha dekat (contoh)", "sideThigh"),
    proceduralAsset("aset-samping-betis-dekat", "Betis dekat (contoh)", "sideShin"),
    proceduralAsset("aset-samping-kaki-dekat", "Kaki/sepatu dekat (contoh)", "sideFoot"),
    proceduralAsset("aset-samping-paha-jauh", "Paha jauh (contoh)", "sideThighFar"),
    proceduralAsset("aset-samping-betis-jauh", "Betis jauh (contoh)", "sideShinFar"),
    proceduralAsset("aset-samping-kaki-jauh", "Kaki/sepatu jauh (contoh)", "sideFootFar"),
    proceduralAsset("aset-wajah-samping-senyum", "Wajah samping senyum", "faceSideSenyum"),
    proceduralAsset("aset-wajah-samping-kedip", "Wajah samping kedip", "faceSideKedip"),
    proceduralAsset("aset-wajah-samping-kaget", "Wajah samping kaget", "faceSideKaget"),
    proceduralAsset("aset-wajah-samping-lebar", "Wajah samping senyum lebar", "faceSideLebar"),
    proceduralAsset("aset-wajah-samping-semangat", "Wajah samping semangat", "faceSideSemangat"),
  ];

  // Rest pose standing in profile. Root at ground level; hip 350 above
  // root, thigh+shin 165+165 to the ankle, shoe sole ~43 below ankle.
  const bones: Bone[] = [
    { id: "bone-root", name: "Root", parentId: null, restX: 512, restY: 880, restRotation: 0, length: 60 },
    { id: "bone-pinggul", name: "Pinggul", parentId: "bone-root", restX: 0, restY: -350, restRotation: 0, length: 90 },
    { id: "bone-dada", name: "Dada", parentId: "bone-pinggul", restX: 6, restY: -165, restRotation: 3, length: 110 },
    { id: "bone-kepala", name: "Kepala", parentId: "bone-dada", restX: 18, restY: -145, restRotation: -3, length: 90 },
    { id: "bone-lengan-atas-jauh", name: "Lengan atas jauh", parentId: "bone-dada", restX: -14, restY: -112, restRotation: 7, length: 150 },
    { id: "bone-lengan-bawah-jauh", name: "Lengan bawah jauh", parentId: "bone-lengan-atas-jauh", restX: 0, restY: 150, restRotation: -10, length: 140 },
    { id: "bone-tangan-jauh", name: "Tangan jauh", parentId: "bone-lengan-bawah-jauh", restX: 0, restY: 140, restRotation: 0, length: 84 },
    { id: "bone-paha-jauh", name: "Paha jauh", parentId: "bone-pinggul", restX: -16, restY: 20, restRotation: 4, length: 165 },
    { id: "bone-betis-jauh", name: "Betis jauh", parentId: "bone-paha-jauh", restX: 0, restY: 165, restRotation: 6, length: 165 },
    { id: "bone-kaki-jauh", name: "Kaki jauh", parentId: "bone-betis-jauh", restX: 0, restY: 165, restRotation: -6, length: 70 },
    { id: "bone-paha-dekat", name: "Paha dekat", parentId: "bone-pinggul", restX: 6, restY: 20, restRotation: -3, length: 165 },
    { id: "bone-betis-dekat", name: "Betis dekat", parentId: "bone-paha-dekat", restX: 0, restY: 165, restRotation: 6, length: 165 },
    { id: "bone-kaki-dekat", name: "Kaki dekat", parentId: "bone-betis-dekat", restX: 0, restY: 165, restRotation: -3, length: 70 },
    { id: "bone-lengan-atas-dekat", name: "Lengan atas dekat", parentId: "bone-dada", restX: 8, restY: -112, restRotation: 4, length: 150 },
    { id: "bone-lengan-bawah-dekat", name: "Lengan bawah dekat", parentId: "bone-lengan-atas-dekat", restX: 0, restY: 150, restRotation: -12, length: 140 },
    { id: "bone-tangan-dekat", name: "Tangan dekat", parentId: "bone-lengan-bawah-dekat", restX: 0, restY: 140, restRotation: 0, length: 84 },
  ];

  const slot = (
    partial: Partial<Slot> & Pick<Slot, "id" | "name" | "boneId" | "z" | "attachment">,
  ): Slot => ({
    visible: true,
    locked: false,
    x: 0,
    y: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    pivotX: 0.5,
    pivotY: 0.5,
    ...partial,
  });

  // Draw order: far leg, far arm, torso, head, face, near leg, near arm.
  // Near stays in front after flipping because flip mirrors geometry,
  // not z-order.
  const slots: Slot[] = [
    slot({ id: "slot-paha-jauh", name: "Paha jauh", boneId: "bone-paha-jauh", z: 1, pivotY: 0.098, attachment: { kind: "sprite", assetId: "aset-samping-paha-jauh" } }),
    slot({ id: "slot-betis-jauh", name: "Betis jauh", boneId: "bone-betis-jauh", z: 2, pivotY: 0.098, attachment: { kind: "sprite", assetId: "aset-samping-betis-jauh" } }),
    slot({ id: "slot-kaki-jauh", name: "Kaki/sepatu jauh", boneId: "bone-kaki-jauh", z: 3, pivotX: 0.324, pivotY: 0.389, attachment: { kind: "sprite", assetId: "aset-samping-kaki-jauh" } }),
    slot({ id: "slot-lengan-atas-jauh", name: "Lengan atas jauh", boneId: "bone-lengan-atas-jauh", z: 4, pivotY: 0.105, attachment: { kind: "sprite", assetId: "aset-samping-lengan-atas-jauh" } }),
    slot({ id: "slot-lengan-bawah-jauh", name: "Lengan bawah jauh", boneId: "bone-lengan-bawah-jauh", z: 5, pivotY: 0.111, attachment: { kind: "sprite", assetId: "aset-samping-lengan-bawah-jauh" } }),
    slot({ id: "slot-tangan-jauh", name: "Tangan jauh (terbuka/kepalan)", boneId: "bone-tangan-jauh", z: 6, pivotX: 0.42, pivotY: 0.13, attachment: { kind: "sprite", assetId: "aset-samping-tangan-jauh" } }),
    slot({ id: "slot-badan-samping", name: "Badan samping", boneId: "bone-dada", z: 7, pivotX: 0.473, pivotY: 0.138, attachment: { kind: "sprite", assetId: "aset-samping-badan" } }),
    slot({ id: "slot-kepala-samping", name: "Kepala samping", boneId: "bone-kepala", z: 8, pivotX: 0.417, pivotY: 0.827, attachment: { kind: "sprite", assetId: "aset-samping-kepala" } }),
    slot({
      id: "slot-wajah-samping",
      name: "Wajah samping (frame per frame)",
      boneId: "bone-kepala",
      z: 9,
      pivotX: 0.417,
      pivotY: 0.827,
      attachment: {
        kind: "sequence",
        loop: true,
        frames: [
          { id: uid("frm"), assetId: "aset-wajah-samping-senyum", duration: 12 },
          { id: uid("frm"), assetId: "aset-wajah-samping-kedip", duration: 3 },
          { id: uid("frm"), assetId: "aset-wajah-samping-senyum", duration: 14 },
          { id: uid("frm"), assetId: "aset-wajah-samping-kedip", duration: 3 },
        ],
      },
    }),
    slot({ id: "slot-paha-dekat", name: "Paha dekat", boneId: "bone-paha-dekat", z: 10, pivotY: 0.098, attachment: { kind: "sprite", assetId: "aset-samping-paha-dekat" } }),
    slot({ id: "slot-betis-dekat", name: "Betis dekat", boneId: "bone-betis-dekat", z: 11, pivotY: 0.098, attachment: { kind: "sprite", assetId: "aset-samping-betis-dekat" } }),
    slot({ id: "slot-kaki-dekat", name: "Kaki/sepatu dekat", boneId: "bone-kaki-dekat", z: 12, pivotX: 0.324, pivotY: 0.389, attachment: { kind: "sprite", assetId: "aset-samping-kaki-dekat" } }),
    slot({ id: "slot-lengan-atas-dekat", name: "Lengan atas dekat", boneId: "bone-lengan-atas-dekat", z: 13, pivotY: 0.105, attachment: { kind: "sprite", assetId: "aset-samping-lengan-atas-dekat" } }),
    slot({ id: "slot-lengan-bawah-dekat", name: "Lengan bawah dekat", boneId: "bone-lengan-bawah-dekat", z: 14, pivotY: 0.111, attachment: { kind: "sprite", assetId: "aset-samping-lengan-bawah-dekat" } }),
    slot({ id: "slot-tangan-dekat", name: "Tangan dekat (terbuka/kepalan)", boneId: "bone-tangan-dekat", z: 15, pivotX: 0.42, pivotY: 0.13, attachment: { kind: "sprite", assetId: "aset-samping-tangan-dekat" } }),
  ];

  const bonesByRole: Partial<Record<BoneRole, Bone>> = {};
  for (const bone of bones) {
    const role = (Object.entries(BONE_ROLE_LABELS) as [BoneRole, string][]).find(
      ([, label]) => label === bone.name,
    )?.[0];
    if (role) {
      bonesByRole[role] = bone;
      bone.presetRoles = [role];
    }
  }
  const docDraft: ProjectDoc = {
    schemaVersion: 1, name, width, height, fps, background: null,
    assets, bones, slots, clips: [], activeClipId: "clip-samping-berjalan",
  };
  const clips = SIDE_PRESET_CLIPS.map((spec) =>
    buildPresetClip(spec, bonesByRole, {
      faceSlotId: "slot-wajah-samping",
      faceAssetIds: faceAssetIdsFor(docDraft, "samping"),
      handTargets: handSwapTargets(docDraft, bonesByRole),
    }),
  );

  const doc: ProjectDoc = {
    schemaVersion: 1,
    name,
    width,
    height,
    fps,
    background: null,
    assets,
    bones,
    slots,
    clips,
    activeClipId: "clip-samping-berjalan",
    flipX: false,
    facing: "kanan",
    sampleVersion: 4,
  };
  return scaleSampleDoc(doc);
}

export function blankDoc(width: number, height: number, fps: number, name: string): ProjectDoc {
  const clip: Clip = {
    id: uid("clip"),
    name: "Clip 1",
    duration: 48,
    loop: true,
    tracks: [],
    markers: [],
  };
  return {
    schemaVersion: 1,
    name,
    width,
    height,
    fps,
    background: null,
    assets: [],
    bones: [
      {
        id: uid("bone"),
        name: "Root",
        parentId: null,
        restX: width / 2,
        restY: height * 0.85,
        restRotation: 0,
        length: Math.min(width, height) * 0.12,
        presetRoles: ["root"],
      },
    ],
    slots: [],
    clips: [clip],
    activeClipId: clip.id,
  };
}

/** Depth of each bone in the hierarchy (for indented lists). */
export function boneDepths(doc: ProjectDoc): Map<string, number> {
  const byId = new Map(doc.bones.map((b) => [b.id, b]));
  const depths = new Map<string, number>();
  const depthOf = (bone: Bone, seen: Set<string>): number => {
    const cached = depths.get(bone.id);
    if (cached !== undefined) return cached;
    if (!bone.parentId || seen.has(bone.id)) return 0;
    const parent = byId.get(bone.parentId);
    if (!parent) return 0;
    seen.add(bone.id);
    const d = depthOf(parent, seen) + 1;
    depths.set(bone.id, d);
    return d;
  };
  for (const bone of doc.bones) depthOf(bone, new Set());
  return depths;
}

/** True when making `parentId` the parent of `boneId` would create a cycle. */
export function wouldCycle(doc: ProjectDoc, boneId: string, parentId: string | null): boolean {
  let cursor: string | null = parentId;
  const seen = new Set<string>();
  while (cursor) {
    if (cursor === boneId) return true;
    if (seen.has(cursor)) return true;
    seen.add(cursor);
    cursor = doc.bones.find((b) => b.id === cursor)?.parentId ?? null;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Artwork slicing (MVP-1): part roles, auto-rig from sliced parts, and a
// built-in whole character to practise slicing on.
// ---------------------------------------------------------------------------

export interface PartRoleInfo {
  id: PartRole;
  label: string;
  /** Bone role this part attaches to when building a rig (null = manual). */
  boneRole: BoneRole | null;
  /** Sensible starting pivot inside the cut-out (fractions of its bbox). */
  pivot: { x: number; y: number };
  /** Draw-order rank among sliced parts (back to front). */
  zRank: number;
  hint: string;
  /** Which character view this role belongs to (for grouped UI). */
  group: "umum" | "depan" | "samping";
  /**
   * Fist variants are swap assets for the hand slot, not slots of their
   * own: rig building leaves them unattached and preset hand swaps /
   * the slot inspector's swap editor use them by name.
   */
  fistVariant?: boolean;
}

export const PART_ROLES: PartRoleInfo[] = [
  { id: "kepala", label: "Kepala", boneRole: "kepala", pivot: { x: 0.5, y: 0.92 }, zRank: 8, group: "umum", hint: "Pivot di leher (bawah kepala). Untuk profil samping, potong kepala menghadap kanan." },
  { id: "badan", label: "Badan", boneRole: "dada", pivot: { x: 0.5, y: 0.22 }, zRank: 7, group: "umum", hint: "Pivot di dada atas." },
  { id: "wajah", label: "Wajah", boneRole: "kepala", pivot: { x: 0.5, y: 0.5 }, zRank: 9, group: "umum", hint: "Menempel ke bone Kepala, di depan kepala." },
  { id: "lenganAtasKanan", label: "Lengan atas kanan", boneRole: "lenganAtasKanan", pivot: { x: 0.18, y: 0.12 }, zRank: 11, group: "depan", hint: "Pivot di bahu. Kanan = sisi kanan layar." },
  { id: "lenganBawahKanan", label: "Lengan bawah kanan", boneRole: "lenganBawahKanan", pivot: { x: 0.25, y: 0.1 }, zRank: 12, group: "depan", hint: "Pivot di siku, tanpa tangan (tangan peran sendiri)." },
  { id: "tanganKanan", label: "Tangan kanan terbuka", boneRole: "tanganKanan", pivot: { x: 0.5, y: 0.14 }, zRank: 13, group: "depan", hint: "Tangan terbuka berjari. Pivot di pergelangan." },
  { id: "tanganKepalanKanan", label: "Tangan kanan kepalan", boneRole: "tanganKanan", pivot: { x: 0.5, y: 0.16 }, zRank: 13, group: "depan", fistVariant: true, hint: "Varian kepalan untuk pergantian gambar saat memukul/berlari. Tidak jadi slot sendiri; dipakai lewat preset atau editor pergantian gambar di inspector slot tangan." },
  { id: "lenganAtasKiri", label: "Lengan atas kiri", boneRole: "lenganAtasKiri", pivot: { x: 0.82, y: 0.12 }, zRank: 4, group: "depan", hint: "Pivot di bahu. Kiri = sisi kiri layar." },
  { id: "lenganBawahKiri", label: "Lengan bawah kiri", boneRole: "lenganBawahKiri", pivot: { x: 0.75, y: 0.1 }, zRank: 5, group: "depan", hint: "Pivot di siku, tanpa tangan (tangan peran sendiri)." },
  { id: "tanganKiri", label: "Tangan kiri terbuka", boneRole: "tanganKiri", pivot: { x: 0.5, y: 0.14 }, zRank: 6, group: "depan", hint: "Tangan terbuka berjari. Pivot di pergelangan." },
  { id: "tanganKepalanKiri", label: "Tangan kiri kepalan", boneRole: "tanganKiri", pivot: { x: 0.5, y: 0.16 }, zRank: 6, group: "depan", fistVariant: true, hint: "Varian kepalan untuk pergantian gambar saat memukul/berlari." },
  { id: "kakiKanan", label: "Kaki kanan", boneRole: "kakiKanan", pivot: { x: 0.5, y: 0.06 }, zRank: 2, group: "depan", hint: "Pivot di pinggul." },
  { id: "kakiKiri", label: "Kaki kiri", boneRole: "kakiKiri", pivot: { x: 0.5, y: 0.06 }, zRank: 1, group: "depan", hint: "Pivot di pinggul." },
  // Tampak samping: karakter profil menghadap kanan. Dekat = sisi ke
  // penonton (di depan), jauh = sisi seberang (di belakang, lebih gelap
  // bila digambar begitu). Balik arah di stage untuk menghadap kiri.
  { id: "lenganAtasDekat", label: "Lengan atas dekat (samping)", boneRole: "lenganAtasDekat", pivot: { x: 0.5, y: 0.1 }, zRank: 15, group: "samping", hint: "Pivot di bahu dekat. Profil menghadap kanan." },
  { id: "lenganBawahDekat", label: "Lengan bawah dekat (samping)", boneRole: "lenganBawahDekat", pivot: { x: 0.5, y: 0.1 }, zRank: 16, group: "samping", hint: "Pivot di siku dekat, tanpa tangan." },
  { id: "tanganDekat", label: "Tangan dekat terbuka (samping)", boneRole: "tanganDekat", pivot: { x: 0.45, y: 0.14 }, zRank: 17, group: "samping", hint: "Tangan terbuka berjari, pivot di pergelangan dekat." },
  { id: "tanganKepalanDekat", label: "Tangan dekat kepalan (samping)", boneRole: "tanganDekat", pivot: { x: 0.45, y: 0.16 }, zRank: 17, group: "samping", fistVariant: true, hint: "Varian kepalan dekat untuk memukul/berlari." },
  { id: "lenganAtasJauh", label: "Lengan atas jauh (samping)", boneRole: "lenganAtasJauh", pivot: { x: 0.5, y: 0.1 }, zRank: 4, group: "samping", hint: "Pivot di bahu jauh (di belakang badan)." },
  { id: "lenganBawahJauh", label: "Lengan bawah jauh (samping)", boneRole: "lenganBawahJauh", pivot: { x: 0.5, y: 0.1 }, zRank: 5, group: "samping", hint: "Pivot di siku jauh, tanpa tangan." },
  { id: "tanganJauh", label: "Tangan jauh terbuka (samping)", boneRole: "tanganJauh", pivot: { x: 0.45, y: 0.14 }, zRank: 6, group: "samping", hint: "Tangan terbuka berjari, pivot di pergelangan jauh." },
  { id: "tanganKepalanJauh", label: "Tangan jauh kepalan (samping)", boneRole: "tanganJauh", pivot: { x: 0.45, y: 0.16 }, zRank: 6, group: "samping", fistVariant: true, hint: "Varian kepalan jauh untuk memukul/berlari." },
  { id: "pahaDekat", label: "Paha dekat (samping)", boneRole: "pahaDekat", pivot: { x: 0.5, y: 0.08 }, zRank: 12, group: "samping", hint: "Pivot di pinggul dekat, ujung bawah di lutut." },
  { id: "betisDekat", label: "Betis dekat (samping)", boneRole: "betisDekat", pivot: { x: 0.5, y: 0.08 }, zRank: 13, group: "samping", hint: "Pivot di lutut dekat, ujung bawah di pergelangan kaki." },
  { id: "kakiDekat", label: "Kaki/sepatu dekat (samping)", boneRole: "kakiDekat", pivot: { x: 0.32, y: 0.38 }, zRank: 14, group: "samping", hint: "Pivot di pergelangan kaki dekat; ujung jari kaki menghadap kanan." },
  { id: "pahaJauh", label: "Paha jauh (samping)", boneRole: "pahaJauh", pivot: { x: 0.5, y: 0.08 }, zRank: 1, group: "samping", hint: "Pivot di pinggul jauh, ujung bawah di lutut." },
  { id: "betisJauh", label: "Betis jauh (samping)", boneRole: "betisJauh", pivot: { x: 0.5, y: 0.08 }, zRank: 2, group: "samping", hint: "Pivot di lutut jauh, ujung bawah di pergelangan kaki." },
  { id: "kakiJauh", label: "Kaki/sepatu jauh (samping)", boneRole: "kakiJauh", pivot: { x: 0.32, y: 0.38 }, zRank: 3, group: "samping", hint: "Pivot di pergelangan kaki jauh; ujung jari kaki menghadap kanan." },
  { id: "lainnya", label: "Lainnya", boneRole: null, pivot: { x: 0.5, y: 0.5 }, zRank: 20, group: "umum", hint: "Prop/aksesori; pasang ke bone manual." },
];

export function partRoleInfo(role: PartRole): PartRoleInfo {
  return PART_ROLES.find((r) => r.id === role) ?? (PART_ROLES[PART_ROLES.length - 1] as PartRoleInfo);
}

/** World pose of every bone in rest pose (no clip keyframes applied). */
export function restBoneWorldPoses(doc: ProjectDoc): Map<string, WorldPose> {
  const restClip: Clip = {
    id: "__rest",
    name: "Rest",
    duration: 1,
    loop: false,
    tracks: [],
    markers: [],
  };
  return boneWorldPoses(doc, restClip, 0);
}

export interface RigBuildResult {
  message: string;
  createdBones: string[];
  attachedParts: string[];
  conflicts: string[];
  missingRoles: PartRole[];
}

const RIG_PARENT: Record<BoneRole, BoneRole | null> = {
  root: null,
  pinggul: "root",
  dada: "pinggul",
  kepala: "dada",
  lenganAtasKanan: "dada",
  lenganBawahKanan: "lenganAtasKanan",
  tanganKanan: "lenganBawahKanan",
  lenganAtasKiri: "dada",
  lenganBawahKiri: "lenganAtasKiri",
  tanganKiri: "lenganBawahKiri",
  kakiKanan: "pinggul",
  kakiKiri: "pinggul",
  lenganAtasDekat: "dada",
  lenganBawahDekat: "lenganAtasDekat",
  tanganDekat: "lenganBawahDekat",
  lenganAtasJauh: "dada",
  lenganBawahJauh: "lenganAtasJauh",
  tanganJauh: "lenganBawahJauh",
  pahaDekat: "pinggul",
  betisDekat: "pahaDekat",
  kakiDekat: "betisDekat",
  pahaJauh: "pinggul",
  betisJauh: "pahaJauh",
  kakiJauh: "betisJauh",
};

const RIG_ORDER: BoneRole[] = [
  "root", "pinggul", "dada", "kepala",
  "lenganAtasKanan", "lenganBawahKanan", "tanganKanan",
  "lenganAtasKiri", "lenganBawahKiri", "tanganKiri",
  "kakiKanan", "kakiKiri",
  "lenganAtasDekat", "lenganBawahDekat", "tanganDekat",
  "lenganAtasJauh", "lenganBawahJauh", "tanganJauh",
  "pahaDekat", "betisDekat", "kakiDekat",
  "pahaJauh", "betisJauh", "kakiJauh",
];

/** Part roles that normally occupy each bone (for conflict detection). */
const BONE_PART_ROLES: Record<BoneRole, PartRole[]> = {
  root: [],
  pinggul: [],
  dada: ["badan"],
  kepala: ["kepala", "wajah"],
  lenganAtasKanan: ["lenganAtasKanan"],
  lenganBawahKanan: ["lenganBawahKanan"],
  tanganKanan: ["tanganKanan"],
  lenganAtasKiri: ["lenganAtasKiri"],
  lenganBawahKiri: ["lenganBawahKiri"],
  tanganKiri: ["tanganKiri"],
  kakiKanan: ["kakiKanan"],
  kakiKiri: ["kakiKiri"],
  lenganAtasDekat: ["lenganAtasDekat"],
  lenganBawahDekat: ["lenganBawahDekat"],
  tanganDekat: ["tanganDekat"],
  lenganAtasJauh: ["lenganAtasJauh"],
  lenganBawahJauh: ["lenganBawahJauh"],
  tanganJauh: ["tanganJauh"],
  pahaDekat: ["pahaDekat"],
  betisDekat: ["betisDekat"],
  kakiDekat: ["kakiDekat"],
  pahaJauh: ["pahaJauh"],
  betisJauh: ["betisJauh"],
  kakiJauh: ["kakiJauh"],
};

interface PartGeom {
  slot: Slot;
  asset: Asset | undefined;
  /** Pivot point in stage coordinates (rest pose). */
  pivot: { x: number; y: number };
  rotation: number;
  scale: number;
  /** Bottom-centre of the original cut rect, stage coordinates. */
  bottom: { x: number; y: number };
  top: { x: number; y: number };
  heightStage: number;
}

function partGeometry(doc: ProjectDoc, slot: Slot, restPoses: Map<string, WorldPose>): PartGeom {
  const asset =
    slot.attachment.kind === "sprite"
      ? doc.assets.find((a) => a.id === (slot.attachment as { assetId: string }).assetId)
      : undefined;
  const world = slotWorld(slot, restPoses);
  const scale = Math.abs(slot.scaleX) || 1;
  const w = asset?.width ?? 100;
  const h = asset?.height ?? 100;
  const slice = asset?.slice;
  const rectCx = slice ? (slice.canvasOffsetX + slice.rect.width / 2) / w : 0.5;
  const rectTop = slice ? slice.canvasOffsetY / h : 0;
  const rectBottom = slice ? (slice.canvasOffsetY + slice.rect.height) / h : 1;
  const toStage = (fx: number, fy: number) => {
    const local = rotatePoint(
      (fx - slot.pivotX) * w * slot.scaleX,
      (fy - slot.pivotY) * h * slot.scaleY,
      world.rotation,
    );
    return { x: world.x + local.x, y: world.y + local.y };
  };
  return {
    slot,
    asset,
    pivot: { x: world.x, y: world.y },
    rotation: world.rotation,
    scale,
    bottom: toStage(rectCx, rectBottom),
    top: toStage(rectCx, rectTop),
    heightStage: h * Math.abs(slot.scaleY || 1),
  };
}

/** Rotation (deg) so a bone pointing down (+Y) aims from `from` to `to`. */
function aimRotation(from: { x: number; y: number }, to: { x: number; y: number }): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.hypot(dx, dy) < 1) return 0;
  return (Math.atan2(-dx, dy) * 180) / Math.PI;
}

/**
 * Build (or complete) the standard bone hierarchy from sliced parts and
 * attach each part to its bone, preserving every part's stage position.
 * Existing standard bones are reused, never duplicated; a bone already
 * occupied by another part is reported as a conflict and left alone.
 * Mutates the draft.
 */
export function buildRigFromParts(draft: ProjectDoc): RigBuildResult {
  const parts = draft.slots.filter((s) => s.partRole && s.partRole !== "lainnya");
  const conflicts: string[] = [];
  if (parts.length === 0) {
    return {
      message:
        "Belum ada bagian berperan. Potong gambar dan beri peran (Kepala, Badan, Lengan, Kaki) dulu, lalu buat rig.",
      createdBones: [],
      attachedParts: [],
      conflicts,
      missingRoles: [],
    };
  }

  // First part per role wins; duplicates are conflicts, not silently rigged.
  const byRole = new Map<PartRole, Slot>();
  for (const slot of parts) {
    const role = slot.partRole as PartRole;
    if (byRole.has(role)) {
      conflicts.push(
        `Bagian "${slot.name}" berperan ${partRoleInfo(role).label} duplikat — tidak dipasang otomatis. Ganti perannya atau hapus salah satu.`,
      );
    } else {
      byRole.set(role, slot);
    }
  }

  const sideMode = [...byRole.keys()].some(
    (role) => partRoleInfo(role).group === "samping",
  );
  const essential: PartRole[] = sideMode
    ? [
        "kepala", "badan",
        "lenganAtasDekat", "lenganAtasJauh",
        "pahaDekat", "betisDekat", "pahaJauh", "betisJauh",
      ]
    : [
        "kepala", "badan", "lenganAtasKanan", "lenganAtasKiri", "kakiKanan", "kakiKiri",
      ];
  const missingRoles = essential.filter((role) => !byRole.has(role));
  const fistParts = [...byRole.entries()]
    .filter(([role]) => partRoleInfo(role).fistVariant)
    .map(([, slot]) => slot.name);

  const restPoses = restBoneWorldPoses(draft);
  const geom = new Map<PartRole, PartGeom>();
  for (const [role, slot] of byRole) geom.set(role, partGeometry(draft, slot, restPoses));

  const sf = Math.min(draft.width, draft.height) / 1024;
  const badan = geom.get("badan");
  const kepala = geom.get("kepala") ?? geom.get("wajah");
  const kakiKanan = geom.get("kakiKanan");
  const kakiKiri = geom.get("kakiKiri");
  const pahaDekat = geom.get("pahaDekat");
  const pahaJauh = geom.get("pahaJauh");

  // Target world position/rotation for each standard bone, derived from
  // where the parts actually are on stage.
  const pinggulPos = badan
    ? {
        x: badan.pivot.x + (badan.bottom.x - badan.pivot.x) * 0.92,
        y: badan.pivot.y + (badan.bottom.y - badan.pivot.y) * 0.92,
      }
    : kakiKanan && kakiKiri
      ? {
          x: (kakiKanan.pivot.x + kakiKiri.pivot.x) / 2,
          y: (kakiKanan.pivot.y + kakiKiri.pivot.y) / 2,
        }
      : pahaDekat && pahaJauh
        ? {
            x: (pahaDekat.pivot.x + pahaJauh.pivot.x) / 2,
            y: (pahaDekat.pivot.y + pahaJauh.pivot.y) / 2,
          }
        : { x: draft.width / 2, y: draft.height * 0.55 };
  const dadaPos = badan
    ? badan.pivot
    : kepala
      ? { x: kepala.pivot.x, y: kepala.pivot.y + draft.height * 0.12 }
      : { x: pinggulPos.x, y: pinggulPos.y - draft.height * 0.18 };
  const kepalaPos = kepala
    ? kepala.pivot
    : { x: dadaPos.x, y: dadaPos.y - draft.height * 0.16 };
  const feetY = Math.max(
    kakiKanan?.bottom.y ?? 0,
    kakiKiri?.bottom.y ?? 0,
    geom.get("kakiDekat")?.bottom.y ?? 0,
    geom.get("kakiJauh")?.bottom.y ?? 0,
    geom.get("betisDekat")?.bottom.y ?? 0,
    geom.get("betisJauh")?.bottom.y ?? 0,
    badan?.bottom.y ?? 0,
    pinggulPos.y + draft.height * 0.2,
  );

  const targetPos: Partial<Record<BoneRole, { x: number; y: number }>> = {
    root: { x: pinggulPos.x, y: feetY },
    pinggul: pinggulPos,
    dada: dadaPos,
    kepala: kepalaPos,
  };
  const targetRot: Partial<Record<BoneRole, number>> = {
    root: 0, pinggul: 0, dada: 0, kepala: 0,
  };
  const targetLen: Partial<Record<BoneRole, number>> = {
    root: 60 * sf,
    pinggul: Math.max(30 * sf, Math.hypot(dadaPos.x - pinggulPos.x, dadaPos.y - pinggulPos.y)),
    dada: Math.max(30 * sf, Math.hypot(kepalaPos.x - dadaPos.x, kepalaPos.y - dadaPos.y)),
    kepala: Math.max(40 * sf, (kepala?.heightStage ?? 120 * sf) * 0.7),
  };

  const limb = (
    role: PartRole,
    boneRole: BoneRole,
    childRole: PartRole | null,
  ) => {
    const g = geom.get(role);
    if (!g) return;
    targetPos[boneRole] = g.pivot;
    const child = childRole ? geom.get(childRole) : undefined;
    const aim = child ? child.pivot : g.bottom;
    targetRot[boneRole] = aimRotation(g.pivot, aim);
    targetLen[boneRole] = Math.max(
      24 * sf,
      child
        ? Math.hypot(child.pivot.x - g.pivot.x, child.pivot.y - g.pivot.y)
        : g.heightStage * 0.85,
    );
  };
  limb("lenganAtasKanan", "lenganAtasKanan", "lenganBawahKanan");
  limb("lenganBawahKanan", "lenganBawahKanan", "tanganKanan");
  limb("tanganKanan", "tanganKanan", null);
  limb("lenganAtasKiri", "lenganAtasKiri", "lenganBawahKiri");
  limb("lenganBawahKiri", "lenganBawahKiri", "tanganKiri");
  limb("tanganKiri", "tanganKiri", null);
  limb("kakiKanan", "kakiKanan", null);
  limb("kakiKiri", "kakiKiri", null);
  limb("lenganAtasDekat", "lenganAtasDekat", "lenganBawahDekat");
  limb("lenganBawahDekat", "lenganBawahDekat", "tanganDekat");
  limb("tanganDekat", "tanganDekat", null);
  limb("lenganAtasJauh", "lenganAtasJauh", "lenganBawahJauh");
  limb("lenganBawahJauh", "lenganBawahJauh", "tanganJauh");
  limb("tanganJauh", "tanganJauh", null);
  limb("pahaDekat", "pahaDekat", "betisDekat");
  limb("betisDekat", "betisDekat", "kakiDekat");
  limb("kakiDekat", "kakiDekat", null);
  limb("pahaJauh", "pahaJauh", "betisJauh");
  limb("betisJauh", "betisJauh", "kakiJauh");
  limb("kakiJauh", "kakiJauh", null);

  // Create missing bones in hierarchy order; reuse existing standard ones.
  const { roles: existing } = matchBoneRoles(draft);
  const bonesByRole: Partial<Record<BoneRole, Bone>> = { ...existing };
  const createdBones: string[] = [];
  const reusedBones: string[] = [];
  // World rest pose per role, filled as we go (parents before children).
  const worldByRole = new Map<BoneRole, WorldPose>();
  for (const role of RIG_ORDER) {
    const bone = bonesByRole[role];
    if (bone) {
      if (!bone.presetRoles?.includes(role)) {
        bone.presetRoles = [...(bone.presetRoles ?? []), role];
      }
      reusedBones.push(bone.name);
      const pose = restPoses.get(bone.id);
      if (pose) worldByRole.set(role, pose);
      continue;
    }
    const pos = targetPos[role];
    if (!pos) continue; // No part for this limb yet; bone comes later.
    const parentRole = RIG_PARENT[role];
    const parentBone = parentRole ? bonesByRole[parentRole] : undefined;
    const parentWorld = parentRole ? worldByRole.get(parentRole) : undefined;
    const rotation = targetRot[role] ?? 0;
    let restX = pos.x;
    let restY = pos.y;
    let restRotation = rotation;
    if (parentBone && parentWorld) {
      const local = rotatePoint(pos.x - parentWorld.x, pos.y - parentWorld.y, -parentWorld.rotation);
      restX = local.x;
      restY = local.y;
      restRotation = rotation - parentWorld.rotation;
    }
    const newBone: Bone = {
      id: uid("bone"),
      name: BONE_ROLE_LABELS[role],
      parentId: parentBone?.id ?? null,
      restX,
      restY,
      restRotation,
      length: targetLen[role] ?? 80 * sf,
      presetRoles: [role],
    };
    draft.bones.push(newBone);
    bonesByRole[role] = newBone;
    createdBones.push(newBone.name);
    worldByRole.set(role, { x: pos.x, y: pos.y, rotation });
  }

  // Attach parts, preserving stage position/rotation.
  const attachedParts: string[] = [];
  const finalRestPoses = restBoneWorldPoses(draft);
  for (const [role, slot] of byRole) {
    // Fist variants stay unattached swap assets (see PartRoleInfo).
    if (partRoleInfo(role).fistVariant) continue;
    const boneRole = partRoleInfo(role).boneRole;
    if (!boneRole) continue;
    const bone = bonesByRole[boneRole];
    if (!bone) {
      conflicts.push(`Bagian "${slot.name}" belum terpasang: bone ${BONE_ROLE_LABELS[boneRole]} belum bisa dibuat.`);
      continue;
    }
    if (slot.boneId === bone.id) {
      attachedParts.push(slot.name);
      continue;
    }
    const occupant = draft.slots.find(
      (s) =>
        s.id !== slot.id &&
        s.boneId === bone.id &&
        ((s.partRole !== undefined && BONE_PART_ROLES[boneRole].includes(s.partRole)) ||
          s.name.trim().toLowerCase() === partRoleInfo(role).label.toLowerCase()),
    );
    if (occupant) {
      conflicts.push(
        `Bone ${bone.name} sudah dipakai bagian "${occupant.name}", jadi "${slot.name}" tidak dipasang. Hapus/pindah bagian lama itu, atau pakai proyek kosong untuk karakter baru.`,
      );
      continue;
    }
    const g = geom.get(role) as PartGeom;
    const bonePose = finalRestPoses.get(bone.id);
    if (!bonePose) continue;
    const local = rotatePoint(g.pivot.x - bonePose.x, g.pivot.y - bonePose.y, -bonePose.rotation);
    slot.boneId = bone.id;
    slot.x = local.x;
    slot.y = local.y;
    slot.rotation = g.rotation - bonePose.rotation;
    attachedParts.push(slot.name);
  }

  if (sideMode && !draft.facing) draft.facing = "kanan";
  const lines: string[] = [];
  if (createdBones.length > 0) lines.push(`Bone dibuat: ${createdBones.join(", ")}.`);
  if (reusedBones.length > 0) lines.push(`Bone yang sudah ada dipakai ulang (tidak diduplikat): ${reusedBones.join(", ")}.`);
  if (attachedParts.length > 0) lines.push(`Bagian terpasang: ${attachedParts.join(", ")}.`);
  if (fistParts.length > 0) {
    lines.push(
      `Varian kepalan (${fistParts.join(", ")}) tersimpan sebagai aset pergantian gambar untuk slot tangan — preset Memukul/Berlari memakainya otomatis bila namanya mengandung "kepalan", atau atur manual di inspector slot tangan.`,
    );
  }
  if (missingRoles.length > 0) {
    lines.push(
      sideMode
        ? `Peran samping yang belum dipotong: ${missingRoles.map((r) => partRoleInfo(r).label).join(", ")}. Preset samping tetap bisa diterapkan: pilih preset Samping lalu klik "Lengkapi rig samping & terapkan" untuk membuat bone yang kurang (bone tanpa gambar tidak menggerakkan apa pun sampai bagiannya dipotong/dipasang).`
        : `Peran yang belum dipotong: ${missingRoles.map((r) => partRoleInfo(r).label).join(", ")}. Preset tetap bisa diterapkan: pilih preset Depan/Samping lalu klik tombol "Lengkapi rig … & terapkan" untuk membuat bone yang kurang.`,
    );
  }
  if (conflicts.length > 0) lines.push(`Konflik: ${conflicts.join(" ")}`);
  if (missingRoles.length === 0 && conflicts.length === 0) {
    lines.push(
      sideMode
        ? "Rig samping lengkap — terapkan preset samping (Berjalan/Berlari/Memukul/dll), putar di stage, dan pakai Balik arah untuk menghadap kiri."
        : "Rig lengkap — sekarang terapkan clip preset (Melambai/Berjalan/dll), lalu putar di stage.",
    );
  }
  return {
    message: lines.join(" "),
    createdBones,
    attachedParts,
    conflicts,
    missingRoles,
  };
}

// ---------------------------------------------------------------------------
// One-click rig completion for preset clips
//
// Applying a side preset to a front rig (or vice versa, or to a partial
// sliced/user rig) must never dead-end at "not supported". Completion
// maps existing bones across views (Kaki kanan -> Paha dekat, Lengan
// kanan chain -> Lengan dekat chain), splits a one-bone leg by adding
// Betis/Kaki descendants, creates any still-missing standard bones from
// the character's current bounds/counterpart limb, repairs the chain
// hierarchy, and attaches matching unattached parts. Assets, slots and
// existing clips are never deleted; rest pose is preserved.
// ---------------------------------------------------------------------------

export interface RigCompletionResult {
  createdBones: string[];
  mappedBones: string[];
  attachedParts: string[];
  conflicts: string[];
  missingBefore: BoneRole[];
  missingAfter: BoneRole[];
  message: string;
}

const SIDE_TARGET_ROLES: BoneRole[] = [
  "root", "pinggul", "dada", "kepala",
  "lenganAtasDekat", "lenganBawahDekat", "tanganDekat",
  "lenganAtasJauh", "lenganBawahJauh", "tanganJauh",
  "pahaDekat", "betisDekat", "kakiDekat",
  "pahaJauh", "betisJauh", "kakiJauh",
];

const FRONT_TARGET_ROLES: BoneRole[] = [
  "root", "pinggul", "dada", "kepala",
  "lenganAtasKanan", "lenganBawahKanan", "tanganKanan",
  "lenganAtasKiri", "lenganBawahKiri", "tanganKiri",
  "kakiKanan", "kakiKiri",
];

/** Equivalent role of a bone/part role in the requested preset view. */
function equivalentRole(role: BoneRole, view: PresetClipSpec["view"]): BoneRole {
  if (view === "samping") {
    const map: Partial<Record<BoneRole, BoneRole>> = {
      lenganAtasKanan: "lenganAtasDekat",
      lenganBawahKanan: "lenganBawahDekat",
      tanganKanan: "tanganDekat",
      lenganAtasKiri: "lenganAtasJauh",
      lenganBawahKiri: "lenganBawahJauh",
      tanganKiri: "tanganJauh",
      kakiKanan: "pahaDekat",
      kakiKiri: "pahaJauh",
    };
    return map[role] ?? role;
  }
  const map: Partial<Record<BoneRole, BoneRole>> = {
    lenganAtasDekat: "lenganAtasKanan",
    lenganBawahDekat: "lenganBawahKanan",
    tanganDekat: "tanganKanan",
    lenganAtasJauh: "lenganAtasKiri",
    lenganBawahJauh: "lenganBawahKiri",
    tanganJauh: "tanganKiri",
    pahaDekat: "kakiKanan",
    betisDekat: "kakiKanan",
    kakiDekat: "kakiKanan",
    pahaJauh: "kakiKiri",
    betisJauh: "kakiKiri",
    kakiJauh: "kakiKiri",
  };
  return map[role] ?? role;
}

/** Infer a preset role from a free-form bone/slot name, in one view. */
function inferRoleFromName(
  name: string,
  view: PresetClipSpec["view"],
): BoneRole | null {
  const n = name.trim().toLowerCase();
  if (!n) return null;
  const near = /(dekat|near|kanan|right)/.test(n);
  const far = /(jauh|far|kiri|left)/.test(n);
  const side = near && !far ? "near" : far && !near ? "far" : null;
  const armRole = (kind: "atas" | "bawah" | "tangan"): BoneRole | null => {
    if (!side) return null;
    if (view === "samping") {
      if (kind === "atas") return side === "near" ? "lenganAtasDekat" : "lenganAtasJauh";
      if (kind === "bawah") return side === "near" ? "lenganBawahDekat" : "lenganBawahJauh";
      return side === "near" ? "tanganDekat" : "tanganJauh";
    }
    if (kind === "atas") return side === "near" ? "lenganAtasKanan" : "lenganAtasKiri";
    if (kind === "bawah") return side === "near" ? "lenganBawahKanan" : "lenganBawahKiri";
    return side === "near" ? "tanganKanan" : "tanganKiri";
  };
  const legRole = (kind: "paha" | "betis" | "kaki"): BoneRole | null => {
    if (!side) return null;
    if (view === "depan") return side === "near" ? "kakiKanan" : "kakiKiri";
    if (kind === "paha") return side === "near" ? "pahaDekat" : "pahaJauh";
    if (kind === "betis") return side === "near" ? "betisDekat" : "betisJauh";
    return side === "near" ? "kakiDekat" : "kakiJauh";
  };
  if (/(kepala|head|wajah|face)/.test(n)) return "kepala";
  if (/(pinggul|hips|pelvis)/.test(n)) return "pinggul";
  if (/(dada|chest|torso|badan|body)/.test(n)) return "dada";
  if (/(root|akar)/.test(n)) return "root";
  if (/(tangan|hand|pergelangan tangan|wrist)/.test(n)) return armRole("tangan");
  if (/(lengan bawah|fore ?arm|siku|elbow)/.test(n)) return armRole("bawah");
  if (/(lengan|arm|bahu|shoulder)/.test(n)) return armRole("atas");
  if (/(betis|shin|calf|lutut|knee)/.test(n)) return legRole("betis");
  if (/(paha|thigh)/.test(n)) return legRole("paha");
  if (/(sepatu|foot|shoe)/.test(n)) return legRole("kaki");
  if (/(kaki|leg)/.test(n)) {
    // "Kaki dekat/jauh" is the profile foot; "Kaki kanan/kiri" is a
    // whole front leg, which becomes the side thigh when split.
    if (view === "samping" && /(dekat|jauh|near|far)/.test(n)) return legRole("kaki");
    return legRole("paha");
  }
  return null;
}

function slotCandidateRole(
  slot: Slot,
  view: PresetClipSpec["view"],
): BoneRole | null {
  if (slot.partRole && slot.partRole !== "lainnya") {
    const info = partRoleInfo(slot.partRole);
    if (info.fistVariant || !info.boneRole) return null;
    return equivalentRole(info.boneRole, view);
  }
  return inferRoleFromName(slot.name, view);
}

interface CharacterBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  centerX: number;
  height: number;
}

function characterBounds(doc: ProjectDoc): CharacterBounds {
  const poses = restBoneWorldPoses(doc);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const include = (x: number, y: number) => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  };
  for (const slot of doc.slots) {
    if (!slot.visible) continue;
    const world = slotWorld(slot, poses);
    const attachment = slot.attachment;
    const assetId =
      attachment.kind === "sprite"
        ? attachment.assetId
        : attachment.frames[0]?.assetId;
    const asset = doc.assets.find((a) => a.id === assetId);
    const w = (asset?.width ?? 80) * Math.abs(slot.scaleX || 1);
    const h = (asset?.height ?? 80) * Math.abs(slot.scaleY || 1);
    const rad = (world.rotation * Math.PI) / 180;
    const ex = (Math.abs(Math.cos(rad)) * w + Math.abs(Math.sin(rad)) * h) / 2;
    const ey = (Math.abs(Math.sin(rad)) * w + Math.abs(Math.cos(rad)) * h) / 2;
    include(world.x - ex, world.y - ey);
    include(world.x + ex, world.y + ey);
  }
  if (!Number.isFinite(minX)) {
    for (const bone of doc.bones) {
      const pose = poses.get(bone.id);
      if (pose) include(pose.x, pose.y);
    }
  }
  if (!Number.isFinite(minX)) {
    minX = doc.width * 0.35;
    maxX = doc.width * 0.65;
    minY = doc.height * 0.12;
    maxY = doc.height * 0.88;
  }
  const sf = Math.min(doc.width, doc.height) / 1024;
  return {
    minX,
    maxX,
    minY,
    maxY,
    centerX: (minX + maxX) / 2,
    height: Math.max(160 * sf, maxY - minY),
  };
}

/**
 * Complete a rig so a preset can be applied, mutating the draft.
 * Sliced parts are rigged first (profile roles produce exact side bone
 * names); front/side bones are mapped across views; missing joints
 * (betis, kaki/sepatu, pergelangan tangan, whole near/far chains, core
 * bones) are created in place. Nothing is deleted.
 */
export function completeRigForPreset(
  draft: ProjectDoc,
  spec: PresetClipSpec,
): RigCompletionResult {
  const view = spec.view;
  const before = presetCompatibility(draft, spec);
  const missingBefore = [...new Set([...before.missingEssential, ...before.missingTracks])];
  const createdBones: string[] = [];
  const mappedBones: string[] = [];
  const attachedParts: string[] = [];
  const conflicts: string[] = [];
  const reparented: string[] = [];
  const sf = Math.min(draft.width, draft.height) / 1024;
  const hadSideParts = draft.slots.some(
    (s) => s.partRole && partRoleInfo(s.partRole).group === "samping",
  );

  // 1) Sliced parts first: profile roles -> exact side bone names.
  let builtNote = "";
  if (draft.slots.some((s) => s.partRole && s.partRole !== "lainnya")) {
    const built = buildRigFromParts(draft);
    conflicts.push(...built.conflicts);
    if (built.createdBones.length > 0 || built.attachedParts.length > 0) {
      builtNote = `Rig dari bagian dibuat/dipakai ulang (${built.attachedParts.length} bagian terpasang).`;
    }
  }

  const roles: Partial<Record<BoneRole, Bone>> = { ...matchBoneRoles(draft).roles };
  const assignRole = (role: BoneRole, bone: Bone) => {
    if (roles[role]) return;
    roles[role] = bone;
    if (!bone.presetRoles?.includes(role)) {
      bone.presetRoles = [...(bone.presetRoles ?? []), role];
    }
    mappedBones.push(`${bone.name} → ${BONE_ROLE_LABELS[role]}`);
  };
  const boneServesTarget = (bone: Bone) =>
    Object.values(roles).some((b) => b?.id === bone.id);

  // 2) Infer roles from attached parts (part role or clear slot name).
  for (const slot of draft.slots) {
    const role = slotCandidateRole(slot, view);
    if (!role || roles[role] || !slot.boneId) continue;
    const bone = draft.bones.find((b) => b.id === slot.boneId);
    if (bone && !boneServesTarget(bone)) assignRole(role, bone);
  }
  // 3) Infer roles from generic bone names ("Lengan kanan", "Arm R"…).
  const targetRoles = view === "samping" ? SIDE_TARGET_ROLES : FRONT_TARGET_ROLES;
  for (const role of targetRoles) {
    if (roles[role]) continue;
    const bone = draft.bones.find(
      (b) => !boneServesTarget(b) && inferRoleFromName(b.name, view) === role,
    );
    if (bone) assignRole(role, bone);
  }
  // 4) Map across views: kanan chain <-> dekat chain, kiri <-> jauh,
  //    whole front leg <-> side thigh (betis/kaki are added below).
  const cross: [BoneRole, BoneRole][] =
    view === "samping"
      ? [
          ["lenganAtasDekat", "lenganAtasKanan"],
          ["lenganBawahDekat", "lenganBawahKanan"],
          ["tanganDekat", "tanganKanan"],
          ["lenganAtasJauh", "lenganAtasKiri"],
          ["lenganBawahJauh", "lenganBawahKiri"],
          ["tanganJauh", "tanganKiri"],
          ["pahaDekat", "kakiKanan"],
          ["pahaJauh", "kakiKiri"],
        ]
      : [
          ["lenganAtasKanan", "lenganAtasDekat"],
          ["lenganBawahKanan", "lenganBawahDekat"],
          ["tanganKanan", "tanganDekat"],
          ["lenganAtasKiri", "lenganAtasJauh"],
          ["lenganBawahKiri", "lenganBawahJauh"],
          ["tanganKiri", "tanganJauh"],
          ["kakiKanan", "pahaDekat"],
          ["kakiKiri", "pahaJauh"],
        ];
  for (const [target, source] of cross) {
    const sourceBone = roles[source] ?? matchBoneRoles(draft).roles[source];
    if (!roles[target] && sourceBone) assignRole(target, sourceBone);
  }

  const bounds = characterBounds(draft);
  const worldOf = (bone: Bone): WorldPose =>
    restBoneWorldPoses(draft).get(bone.id) ?? {
      x: bounds.centerX,
      y: bounds.maxY,
      rotation: 0,
    };
  const centerX =
    (roles.dada ? worldOf(roles.dada).x : undefined) ??
    (roles.pinggul ? worldOf(roles.pinggul).x : undefined) ??
    bounds.centerX;

  const createBone = (
    role: BoneRole,
    parent: Bone | null,
    worldPos: { x: number; y: number },
    worldRotation: number,
    length: number,
  ): Bone => {
    let restX = worldPos.x;
    let restY = worldPos.y;
    let restRotation = worldRotation;
    if (parent) {
      const parentWorld = worldOf(parent);
      const local = rotatePoint(
        worldPos.x - parentWorld.x,
        worldPos.y - parentWorld.y,
        -parentWorld.rotation,
      );
      restX = local.x;
      restY = local.y;
      restRotation = worldRotation - parentWorld.rotation;
    }
    const bone: Bone = {
      id: uid("bone"),
      name: BONE_ROLE_LABELS[role],
      parentId: parent?.id ?? null,
      restX,
      restY,
      restRotation,
      length: Math.max(28 * sf, length),
      presetRoles: [role],
    };
    draft.bones.push(bone);
    roles[role] = bone;
    createdBones.push(bone.name);
    return bone;
  };

  // 5) Core bones.
  if (!roles.root) {
    createBone("root", null, { x: centerX, y: bounds.maxY }, 0, 60 * sf);
  }
  if (!roles.pinggul && roles.root) {
    const dadaWorld = roles.dada ? worldOf(roles.dada) : null;
    createBone(
      "pinggul",
      roles.root,
      dadaWorld
        ? { x: dadaWorld.x, y: dadaWorld.y + bounds.height * 0.18 }
        : { x: centerX, y: bounds.minY + bounds.height * 0.52 },
      0,
      bounds.height * 0.18,
    );
  }
  if (!roles.dada && roles.pinggul) {
    const pinggulWorld = worldOf(roles.pinggul);
    createBone(
      "dada",
      roles.pinggul,
      { x: pinggulWorld.x, y: pinggulWorld.y - bounds.height * 0.18 },
      0,
      bounds.height * 0.16,
    );
  }
  if (!roles.kepala && roles.dada) {
    const dadaWorld = worldOf(roles.dada);
    createBone(
      "kepala",
      roles.dada,
      {
        x: dadaWorld.x + (view === "samping" ? bounds.height * 0.02 : 0),
        y: dadaWorld.y - bounds.height * 0.16,
      },
      0,
      bounds.height * 0.12,
    );
  }

  // 6) Limb chains: create whatever joint is still missing.
  interface Chain {
    chainRoles: BoneRole[];
    counterpart: BoneRole[];
    parentRole: BoneRole;
    kind: "arm" | "leg";
    side: "near" | "far";
  }
  const chains: Chain[] =
    view === "samping"
      ? [
          { chainRoles: ["lenganAtasDekat", "lenganBawahDekat", "tanganDekat"], counterpart: ["lenganAtasJauh", "lenganBawahJauh", "tanganJauh"], parentRole: "dada", kind: "arm", side: "near" },
          { chainRoles: ["lenganAtasJauh", "lenganBawahJauh", "tanganJauh"], counterpart: ["lenganAtasDekat", "lenganBawahDekat", "tanganDekat"], parentRole: "dada", kind: "arm", side: "far" },
          { chainRoles: ["pahaDekat", "betisDekat", "kakiDekat"], counterpart: ["pahaJauh", "betisJauh", "kakiJauh"], parentRole: "pinggul", kind: "leg", side: "near" },
          { chainRoles: ["pahaJauh", "betisJauh", "kakiJauh"], counterpart: ["pahaDekat", "betisDekat", "kakiDekat"], parentRole: "pinggul", kind: "leg", side: "far" },
        ]
      : [
          { chainRoles: ["lenganAtasKanan", "lenganBawahKanan", "tanganKanan"], counterpart: ["lenganAtasKiri", "lenganBawahKiri", "tanganKiri"], parentRole: "dada", kind: "arm", side: "near" },
          { chainRoles: ["lenganAtasKiri", "lenganBawahKiri", "tanganKiri"], counterpart: ["lenganAtasKanan", "lenganBawahKanan", "tanganKanan"], parentRole: "dada", kind: "arm", side: "far" },
          { chainRoles: ["kakiKanan"], counterpart: ["kakiKiri"], parentRole: "pinggul", kind: "leg", side: "near" },
          { chainRoles: ["kakiKiri"], counterpart: ["kakiKanan"], parentRole: "pinggul", kind: "leg", side: "far" },
        ];
  const defaultLengths = (chain: Chain): number[] =>
    chain.kind === "arm"
      ? [bounds.height * 0.17, bounds.height * 0.15, bounds.height * 0.09]
      : view === "samping"
        ? [bounds.height * 0.19, bounds.height * 0.19, bounds.height * 0.08]
        : [bounds.height * 0.32];

  for (const chain of chains) {
    chain.chainRoles.forEach((role, index) => {
      if (roles[role]) return;
      const parent =
        index === 0
          ? roles[chain.parentRole]
          : roles[chain.chainRoles[index - 1] as BoneRole];
      if (!parent) return;
      const counterpartRole = chain.counterpart[index] as BoneRole;
      const counterpart = roles[counterpartRole];
      const lengths = defaultLengths(chain);
      let worldPos: { x: number; y: number };
      let worldRotation: number;
      let length = counterpart?.length ?? (lengths[index] as number);
      if (index === 0 && counterpart) {
        const cw = worldOf(counterpart);
        worldPos = { x: centerX * 2 - cw.x, y: cw.y };
        worldRotation = -cw.rotation;
      } else if (index === 0) {
        const parentWorld = worldOf(parent);
        const offsetX =
          chain.kind === "arm"
            ? view === "samping"
              ? bounds.height * (chain.side === "near" ? 0.012 : -0.025)
              : bounds.height * (chain.side === "near" ? 0.13 : -0.13)
            : view === "samping"
              ? bounds.height * (chain.side === "near" ? 0.01 : -0.02)
              : bounds.height * (chain.side === "near" ? 0.08 : -0.08);
        const offsetY =
          chain.kind === "arm" ? -bounds.height * 0.11 : bounds.height * 0.02;
        const rotated = rotatePoint(offsetX, offsetY, parentWorld.rotation);
        worldPos = { x: parentWorld.x + rotated.x, y: parentWorld.y + rotated.y };
        worldRotation =
          parentWorld.rotation +
          (chain.kind === "arm"
            ? view === "samping"
              ? chain.side === "near" ? 4 : 7
              : chain.side === "near" ? -18 : 18
            : view === "samping"
              ? chain.side === "near" ? -3 : 4
              : chain.side === "near" ? -5 : 5);
      } else {
        const parentWorld = worldOf(parent);
        // Splitting a whole front leg: knee at ~52% of the old leg bone,
        // ankle after the new betis, so the new joints land on the limb.
        const parentIsWholeLeg =
          chain.kind === "leg" &&
          index === 1 &&
          (parent.presetRoles?.includes("kakiKanan") ||
            parent.presetRoles?.includes("kakiKiri") ||
            /kaki|leg/i.test(parent.name));
        const segment = parentIsWholeLeg ? parent.length * 0.52 : parent.length;
        if (parentIsWholeLeg) length = parent.length * 0.42;
        const end = rotatePoint(0, segment, parentWorld.rotation);
        worldPos = { x: parentWorld.x + end.x, y: parentWorld.y + end.y };
        const bend =
          chain.kind === "arm" ? (index === 1 ? -12 : 0) : index === 1 ? 6 : -3;
        worldRotation = parentWorld.rotation + bend;
      }
      createBone(role, parent, worldPos, worldRotation, length);
    });
  }

  // 7) Repair hierarchy so parent tracks actually carry child joints.
  //    Rest pose is preserved exactly; keyframes are re-expressed in
  //    the new parent space (exact when the new parent chain was static
  //    in existing clips, which holds for freshly created joints).
  const ensureParent = (role: BoneRole, parentRole: BoneRole) => {
    const bone = roles[role];
    const parent = roles[parentRole];
    if (!bone || !parent || bone.id === parent.id || bone.parentId === parent.id) return;
    if (wouldCycle(draft, bone.id, parent.id)) {
      conflicts.push(
        `Bone ${bone.name} tidak dipindah ke bawah ${parent.name} karena akan membuat lingkaran hierarki.`,
      );
      return;
    }
    const oldParent = bone.parentId
      ? draft.bones.find((b) => b.id === bone.parentId)
      : undefined;
    const fromWorld: WorldPose = oldParent
      ? worldOf(oldParent)
      : { x: 0, y: 0, rotation: 0 };
    const toWorld = worldOf(parent);
    const convert = (pose: LocalPose): LocalPose => {
      const offset = rotatePoint(pose.x, pose.y, fromWorld.rotation);
      const desired = {
        x: fromWorld.x + offset.x,
        y: fromWorld.y + offset.y,
        rotation: fromWorld.rotation + pose.rotation,
      };
      const local = rotatePoint(
        desired.x - toWorld.x,
        desired.y - toWorld.y,
        -toWorld.rotation,
      );
      return { x: local.x, y: local.y, rotation: desired.rotation - toWorld.rotation };
    };
    const rest = convert({
      x: bone.restX,
      y: bone.restY,
      rotation: bone.restRotation,
    });
    bone.restX = rest.x;
    bone.restY = rest.y;
    bone.restRotation = rest.rotation;
    for (const clip of draft.clips) {
      for (const track of clip.tracks) {
        if (track.boneId !== bone.id) continue;
        for (const k of track.keys) {
          const converted = convert(k);
          k.x = converted.x;
          k.y = converted.y;
          k.rotation = converted.rotation;
        }
      }
    }
    bone.parentId = parent.id;
    reparented.push(`${bone.name} di bawah ${parent.name}`);
  };
  ensureParent("pinggul", "root");
  ensureParent("dada", "pinggul");
  ensureParent("kepala", "dada");
  for (const chain of chains) {
    chain.chainRoles.forEach((role, index) => {
      ensureParent(
        role,
        index === 0
          ? chain.parentRole
          : (chain.chainRoles[index - 1] as BoneRole),
      );
    });
  }

  // 8) Attach matching parts that are unattached (or explicitly roled
  //    parts sitting on an ancestor/generic bone), preserving position.
  const isAncestor = (ancestorId: string, bone: Bone): boolean => {
    let cursor: string | null = bone.parentId;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor)) {
      if (cursor === ancestorId) return true;
      seen.add(cursor);
      cursor = draft.bones.find((b) => b.id === cursor)?.parentId ?? null;
    }
    return false;
  };
  for (const slot of draft.slots) {
    const role = slotCandidateRole(slot, view);
    if (!role) continue;
    const bone = roles[role];
    if (!bone || slot.boneId === bone.id) continue;
    const occupant = draft.slots.find(
      (s) =>
        s.id !== slot.id &&
        s.boneId === bone.id &&
        slotCandidateRole(s, view) === role &&
        s.partRole === slot.partRole,
    );
    if (occupant) {
      if (!slot.boneId) {
        conflicts.push(
          `Bagian "${slot.name}" tidak dipasang ke ${bone.name} karena sudah ada "${occupant.name}" dengan peran yang sama.`,
        );
      }
      continue;
    }
    const currentBone = slot.boneId
      ? draft.bones.find((b) => b.id === slot.boneId)
      : undefined;
    const canMove =
      !slot.boneId ||
      (slot.partRole !== undefined &&
        slot.partRole !== "lainnya" &&
        currentBone !== undefined &&
        (isAncestor(currentBone.id, bone) || !boneServesTarget(currentBone)));
    if (!canMove) continue;
    const poses = restBoneWorldPoses(draft);
    const world = slotWorld(slot, poses);
    const bonePose = poses.get(bone.id);
    if (!bonePose) continue;
    const local = rotatePoint(world.x - bonePose.x, world.y - bonePose.y, -bonePose.rotation);
    slot.boneId = bone.id;
    slot.x = local.x;
    slot.y = local.y;
    slot.rotation = world.rotation - bonePose.rotation;
    attachedParts.push(slot.name);
  }

  if (view === "samping" && hadSideParts && !draft.facing) {
    draft.facing = "kanan";
  }

  const emptyRoles = targetRoles.filter((role) => {
    const bone = roles[role];
    return (
      bone !== undefined &&
      !draft.slots.some((s) => s.boneId === bone.id) &&
      role !== "root" &&
      role !== "pinggul"
    );
  });
  const lines: string[] = [];
  if (builtNote) lines.push(builtNote);
  if (mappedBones.length > 0) {
    lines.push(`Bone lama dipetakan: ${mappedBones.join("; ")}.`);
  }
  if (createdBones.length > 0) {
    lines.push(`Bone dibuat: ${createdBones.join(", ")}.`);
  }
  if (reparented.length > 0) {
    lines.push(`Hierarki dirapikan: ${reparented.join("; ")}.`);
  }
  if (attachedParts.length > 0) {
    lines.push(`Bagian dipasang ke bone-nya: ${attachedParts.join(", ")}.`);
  }
  if (
    createdBones.length === 0 &&
    mappedBones.length === 0 &&
    attachedParts.length === 0 &&
    reparented.length === 0
  ) {
    lines.push(
      `Rig sudah lengkap untuk preset ${view === "samping" ? "Samping" : "Depan"}.`,
    );
  }
  if (emptyRoles.length > 0) {
    lines.push(
      `Bone ${emptyRoles.map((r) => BONE_ROLE_LABELS[r]).join(", ")} belum punya gambar — preset tetap jalan, tapi bagian itu baru terlihat bergerak setelah slot/gambar dipasang ke bone tersebut (mis. potong peran sampingnya di Potong gambar).`,
    );
  }
  if (view === "samping" && draft.facing === "depan") {
    lines.push(
      "Gambar karakter tetap tampak depan; yang dilengkapi adalah rig sampingnya (lutut/pergelangan). Untuk profil sungguhan, potong karakter samping dengan peran dekat/jauh atau buka proyek contoh tampak samping.",
    );
  }
  if (view === "depan" && draft.facing === "kanan") {
    lines.push(
      "Gambar karakter tetap tampak samping; preset Depan diterapkan ke rig yang sama (dekat = kanan, jauh = kiri).",
    );
  }
  if (conflicts.length > 0) lines.push(`Konflik: ${conflicts.join(" ")}`);

  return {
    createdBones,
    mappedBones,
    attachedParts,
    conflicts,
    missingBefore,
    missingAfter: presetCompatibility(draft, spec).missingEssential,
    message: lines.join(" "),
  };
}

/**
 * Complete the rig for a preset and apply it in one step (one undo
 * step in the UI). This is the "Lengkapi rig … & terapkan" button.
 */
export function applyPresetAfterRigCompletion(
  draft: ProjectDoc,
  spec: PresetClipSpec,
): ApplyPresetResult & { completion: RigCompletionResult } {
  const completion = completeRigForPreset(draft, spec);
  const applied = applyPresetClip(draft, spec);
  return {
    clip: applied.clip,
    completion,
    message: `${completion.message} ${applied.message}`,
  };
}

/**
 * Built-in whole character (one flat image, limbs separated) so users can
 * practise slicing without importing a file first. 800×1000, transparent.
 */
export function makeWholeCharacterCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 800;
  canvas.height = 1000;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const limbSeg = (
    x1: number, y1: number, x2: number, y2: number,
    width: number, fill: string,
  ) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineWidth = width + 12;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineWidth = width;
    ctx.strokeStyle = fill;
    ctx.stroke();
  };

  // Legs (behind torso bottom), separated with a clear gap.
  limbSeg(332, 580, 318, 872, 84, PANTS);
  limbSeg(468, 580, 482, 872, 84, PANTS);
  // Shoes, toes pointing outward.
  for (const s of [-1, 1]) {
    const cx = 400 + s * 88;
    roundedRect(ctx, cx - 62, 862, 124, 52, 24);
    ctx.fillStyle = SHOE;
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = INK;
    ctx.stroke();
    roundedRect(ctx, cx - 62, 898, 124, 18, 9);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.stroke();
  }

  // Arms angled down-out, clear of the torso so they slice cleanly.
  for (const s of [-1, 1]) {
    const shoulder = { x: 400 + s * 118, y: 362 };
    const elbow = { x: 400 + s * 212, y: 528 };
    const hand = { x: 400 + s * 262, y: 692 };
    limbSeg(elbow.x, elbow.y, hand.x, hand.y, 56, SKIN);
    limbSeg(shoulder.x, shoulder.y, elbow.x, elbow.y, 62, SKIN);
    // Sleeve over the upper arm.
    limbSeg(
      shoulder.x, shoulder.y,
      shoulder.x + (elbow.x - shoulder.x) * 0.55,
      shoulder.y + (elbow.y - shoulder.y) * 0.55,
      76, SHIRT,
    );
    // Open hand with fingers, angled along the forearm.
    ctx.save();
    ctx.translate(hand.x, hand.y - 18);
    ctx.rotate(s * 0.32);
    ctx.scale(s, 1);
    ctx.translate(-60, -22);
    drawOpenHand(ctx, 120, 160, SKIN, false);
    ctx.restore();
  }

  // Torso.
  ctx.beginPath();
  ctx.moveTo(282, 332);
  ctx.quadraticCurveTo(400, 306, 518, 332);
  ctx.lineTo(542, 612);
  ctx.quadraticCurveTo(400, 638, 258, 612);
  ctx.closePath();
  ctx.fillStyle = SHIRT;
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(486, 326);
  ctx.lineTo(542, 612);
  ctx.lineTo(492, 620);
  ctx.lineTo(452, 336);
  ctx.closePath();
  ctx.fillStyle = SHIRT_DARK;
  ctx.fill();
  // Bomber zipper, chest emblem, and orange hem match the rigged sample.
  ctx.beginPath();
  ctx.moveTo(400, 344);
  ctx.lineTo(400, 574);
  ctx.lineWidth = 10;
  ctx.strokeStyle = SHIRT_DARK;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(400, 346);
  ctx.lineTo(400, 570);
  ctx.lineWidth = 4;
  ctx.strokeStyle = SHOE;
  ctx.stroke();
  roundedRect(ctx, 406, 370, 16, 26, 5);
  ctx.fillStyle = SHOE;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(400, 482, 13, 0, Math.PI * 2);
  ctx.fillStyle = SHOE;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(394, 482);
  ctx.lineTo(406, 482);
  ctx.moveTo(400, 476);
  ctx.lineTo(400, 488);
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#fff1e5";
  ctx.stroke();
  roundedRect(ctx, 362, 452, 76, 62, 12);
  ctx.fillStyle = SHIRT_DARK;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(400, 484, 13, 0, Math.PI * 2);
  ctx.fillStyle = SHOE;
  ctx.fill();
  ctx.fillStyle = "#ffd1a1";
  ctx.fillRect(262, 574, 276, 34);
  ctx.strokeRect(262, 574, 276, 34);

  // Neck + head.
  roundedRect(ctx, 364, 272, 72, 84, 16);
  ctx.fillStyle = SKIN;
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = INK;
  ctx.stroke();
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(400 + s * 114, 196, 26, 0, Math.PI * 2);
    ctx.fillStyle = SKIN;
    ctx.fill();
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(400, 188, 116, 0, Math.PI * 2);
  ctx.fillStyle = SKIN;
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(400, 182, 116, Math.PI * 1.02, Math.PI * 1.98);
  ctx.quadraticCurveTo(448, 104, 400, 122);
  ctx.quadraticCurveTo(344, 100, 286, 176);
  ctx.closePath();
  ctx.fillStyle = HAIR;
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(314, 174);
  ctx.quadraticCurveTo(354, 140, 392, 162);
  ctx.quadraticCurveTo(430, 178, 494, 150);
  ctx.quadraticCurveTo(474, 192, 440, 198);
  ctx.quadraticCurveTo(416, 198, 398, 184);
  ctx.quadraticCurveTo(354, 204, 314, 174);
  ctx.closePath();
  ctx.fillStyle = HAIR;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(340, 164);
  ctx.quadraticCurveTo(394, 150, 450, 166);
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#8e78eb";
  ctx.stroke();
  // Face.
  ctx.fillStyle = INK;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(400 + s * 60, 166);
    ctx.quadraticCurveTo(400 + s * 44, 158, 400 + s * 28, 166);
    ctx.lineWidth = 6;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(400 + s * 44, 196, 11, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(400 + s * 44 + 3, 190, 4, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(400 + s * 72, 238, 17, 11, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(240,145,115,0.42)";
    ctx.fill();
    ctx.fillStyle = INK;
  }
  ctx.beginPath();
  ctx.moveTo(400, 356);
  ctx.lineTo(400, 564);
  ctx.lineWidth = 4;
  ctx.strokeStyle = SHOE;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(404, 210);
  ctx.quadraticCurveTo(414, 226, 400, 230);
  ctx.lineWidth = 5;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(400, 240, 28, Math.PI * 0.15, Math.PI * 0.85);
  ctx.lineWidth = 7;
  ctx.stroke();
  return canvas;
}

/**
 * Built-in whole SIDE character (profile facing right, near/far limbs
 * separated) to practise slicing a profile character. Composed from the
 * same procedural parts as the side sample, laid out flat on 800x1000.
 */
export function makeWholeSideCharacterCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 800;
  canvas.height = 1000;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const put = (id: string, x: number, y: number) => {
    ctx.drawImage(makeProceduralCanvas(id), x, y);
  };
  // Far limbs first (behind), offset left so they slice separately.
  put("sideThighFar", 300, 540);
  put("sideShinFar", 318, 705);
  put("sideFootFar", 300, 858);
  put("sideArmUpperFar", 318, 300);
  put("sideArmForeFar", 330, 452);
  put("sideHandOpenFar", 322, 580);
  // Torso + head + face.
  put("sideTorso", 330, 262);
  put("sideHead", 330, 36);
  put("faceSideSenyum", 330, 36);
  // Near limbs in front, offset right.
  put("sideThigh", 392, 540);
  put("sideShin", 410, 705);
  put("sideFoot", 392, 858);
  put("sideArmUpper", 404, 300);
  put("sideArmFore", 416, 452);
  put("sideHandOpen", 408, 580);
  return canvas;
}
