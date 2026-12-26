// Domain model for the rigging studio.
//
// Model: Bone -> Slot -> Attachment (sprite, textured mesh, or frame
// sequence with per-frame exposure durations). Rest pose lives on the bones;
// animated pose lives in clip keyframes and never writes back to rest.
//
// Export time is canonical integer frames. Playback preview may sample bone
// poses between frames; frame-based exposures and exports remain discrete.

export type Interp = "linear" | "easeInOut" | "smooth" | "step";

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

export interface Asset {
  id: string;
  name: string;
  kind: "blob" | "procedural";
  blobKey?: string;
  proceduralId?: string;
  width: number;
  height: number;
  mime?: string;
  /** Editor-owned cel image; not a standalone imported library asset. */
  generatedCel?: true;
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
  kind: "kotak" | "polygon" | "mask";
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

export const MAX_EXPOSURE_OFFSET = 8_192;
export const MAX_MESH_GRID = 8;
export const MAX_MESH_VERTICES = 81;
export const MAX_MESH_TRIANGLES = 128;
export const MAX_MESH_INFLUENCES = 4;
export const MESH_COORD_LIMIT = 16;
export const MAX_IK_COORD = 1_000_000;

export interface SeqFrame {
  id: string;
  assetId: string;
  duration: number; // exposure in frames (1 = on 1s, 2 = on 2s, large = hold)
  /** Registration in source pixels relative to the slot pivot; omitted means zero. */
  offsetX?: number;
  offsetY?: number;
}

/** Position or deformation offset normalized by source width and height. */
export interface MeshPoint {
  x: number;
  y: number;
}

export interface MeshWeight {
  boneId: string;
  weight: number;
}

export interface MeshVertex extends MeshPoint {
  u: number;
  v: number;
  /** Unassigned weight follows the slot's own transform. */
  weights: MeshWeight[];
}

export interface MeshAttachment {
  kind: "mesh";
  assetId: string;
  vertices: MeshVertex[];
  triangles: [number, number, number][];
}

export type Attachment =
  | { kind: "sprite"; assetId: string }
  | { kind: "sequence"; frames: SeqFrame[]; loop: boolean }
  | MeshAttachment;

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
  rotationMode?: "shortest" | "continuous";
}

export interface BoneTrack {
  boneId: string;
  keys: Keyframe[];
}

export interface SlotTransform {
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
}

export interface SlotTransformKeyframe extends SlotTransform {
  id: string;
  frame: number;
  interp: Interp;
  rotationMode?: "shortest" | "continuous";
}

export interface SlotTrack {
  slotId: string;
  keys: SlotTransformKeyframe[];
}

export interface MeshKeyframe {
  id: string;
  frame: number;
  interp: Interp;
  offsets: MeshPoint[];
}

export interface MeshTrack {
  slotId: string;
  keys: MeshKeyframe[];
}

export interface IKPoint {
  x: number;
  y: number;
}

/** Signed angular offsets in degrees from a bone's local rest rotation. */
export interface IKAngleLimit {
  min: number;
  max: number;
}

export interface IKTargetKeyframe {
  id: string;
  frame: number;
  target: IKPoint; // unmirrored document coordinates
  pole: IKPoint | null; // unmirrored document coordinates
  blend: number;
  locked: boolean; // hold this target at full IK until the next key
  interp: Interp;
}

export interface IKConstraintTrack {
  lowerBoneId: string;
  upperBoneId: string; // direct parent of lowerBoneId
  upperLimit?: IKAngleLimit;
  lowerLimit?: IKAngleLimit;
  keys: IKTargetKeyframe[];
}

export interface BeatMarker {
  id: string;
  frame: number;
  label: string;
}

export type CameraPose = { x: number; y: number; zoom: number };
export type CameraKeyframe = CameraPose & { id: string; frame: number; interp: Interp };
export type BackgroundLayer = { assetId: string; fit: "cover" | "contain" | "stretch"; opacity: number };
export interface AudioAsset { id: string; name: string; blobKey: string; mime: "audio/wav"; duration: number }
export interface ClipAudio { assetId: string; startFrame: number; offsetSeconds: number; gain: number; muted: boolean }

export interface Clip {
  id: string;
  name: string;
  duration: number; // frames
  loop: boolean;
  tracks: BoneTrack[];
  /** Optional for backward compatibility; absent means all slots use static transforms. */
  slotTracks?: SlotTrack[];
  /** Absent tracks leave the mesh at its undeformed vertex positions. */
  meshTracks?: MeshTrack[];
  /** Absent tracks leave bone motion entirely in FK. */
  ikTracks?: IKConstraintTrack[];
  cameraKeys?: CameraKeyframe[];
  audio?: ClipAudio;
  markers: BeatMarker[];
  /**
   * Optional per-clip replacement exposures for a sequence slot, keyed by
   * slot id. Lets one frame-by-frame slot (e.g. the sample face) show a
   * different expression timing in each clip; slots without an override
   * use their attachment frames in every clip.
   */
  sequenceOverrides?: Record<string, SeqFrame[]>;
  /**
   * Timed image swaps for sprite and mesh slots, keyed by slot id: at each
   * listed frame the slot's image changes (e.g. open hand -> fist at the
   * punch beat) without touching the slot's bone, pivot, or mesh UVs.
   * The last swap at or before the frame wins; before the first swap
   * the slot's own attachment shows.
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
  backgroundLayer?: BackgroundLayer;
  assets: Asset[];
  audioAssets?: AudioAsset[];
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
// Artwork slicing: part-role metadata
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
