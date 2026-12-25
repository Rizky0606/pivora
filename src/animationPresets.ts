import { restBoneWorldPoses, rotatePoint, slotWorld, type WorldPose } from "./animationEvaluator";
import { IKHierarchyError, reparentBoneInPlacePreservingMotion } from "./riggingOperations";
import { artworkPart } from "./fantasyArtwork";
import {
  partRoleInfo,
  uid,
  type Asset,
  type AttachmentSwap,
  type Bone,
  type BoneRole,
  type BoneTrack,
  type Clip,
  type Interp,
  type Keyframe,
  type PartRole,
  type ProjectDoc,
  type SeqFrame,
  type Slot,
} from "./model";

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

function key(frame: number, x: number, y: number, rotation: number, interp: Interp = "smooth"): Keyframe {
  return { id: uid("key"), frame, x, y, rotation, interp };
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
 * Find hand swap targets in a document: the image slot attached to each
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
      (s) => s.boneId === bone.id && s.attachment.kind !== "sequence",
    );
    const attachment = slot?.attachment;
    if (!slot || !attachment || attachment.kind === "sequence") continue;
    const openAsset =
      doc.assets.find((a) => a.proceduralId && artworkPart(a.proceduralId) === procedural.terbuka) ??
      doc.assets.find((a) => a.id === attachment.assetId);
    const fistAsset =
      doc.assets.find((a) => a.proceduralId && artworkPart(a.proceduralId) === procedural.kepalan) ??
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
    const asset = doc.assets.find((a) => a.proceduralId && artworkPart(a.proceduralId) === `${prefix}${suffix}`);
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

// Auto-rig from sliced parts.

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
  const attachment = slot.attachment;
  const asset = attachment.kind === "sequence"
    ? undefined
    : doc.assets.find((a) => a.id === attachment.assetId);
  const world = slotWorld(slot, restPoses);
  const scale = Math.abs(slot.scaleX) || 1;
  const w = asset?.width ?? 100;
  const h = asset?.height ?? 100;
  const slice = asset?.slice;
  let rectCx = slice ? (slice.canvasOffsetX + slice.rect.width / 2) / w : 0.5;
  let rectTop = slice ? slice.canvasOffsetY / h : 0;
  let rectBottom = slice ? (slice.canvasOffsetY + slice.rect.height) / h : 1;
  let height = h;
  if (attachment.kind === "mesh") {
    let left = Infinity;
    let right = -Infinity;
    rectTop = Infinity;
    rectBottom = -Infinity;
    for (const point of attachment.vertices) {
      left = Math.min(left, point.x);
      right = Math.max(right, point.x);
      rectTop = Math.min(rectTop, point.y);
      rectBottom = Math.max(rectBottom, point.y);
    }
    rectCx = (left + right) / 2;
    height = (rectBottom - rectTop) * h;
  }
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
    heightStage: height * Math.abs(slot.scaleY || 1),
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
  blockedByIK?: true;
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
    const assetId = attachment.kind === "sequence" ? attachment.frames[0]?.assetId : attachment.assetId;
    const asset = doc.assets.find((a) => a.id === assetId);
    if (attachment.kind === "mesh" && asset) {
      for (const vertex of attachment.vertices) {
        const point = rotatePoint(
          (vertex.x - slot.pivotX) * asset.width * slot.scaleX,
          (vertex.y - slot.pivotY) * asset.height * slot.scaleY,
          world.rotation,
        );
        include(world.x + point.x, world.y + point.y);
      }
      continue;
    }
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
  if (!draft.clips.some((clip) => clip.ikTracks?.length)) return completeRigInPlace(draft, spec);

  // Completion can discover a conflicting reparent late. Stage just the
  // rows it mutates; existing track keys and slot attachments stay untouched.
  const staged = {
    ...draft,
    bones: draft.bones.map((bone) => ({ ...bone })),
    slots: draft.slots.map((slot) => ({ ...slot })),
    clips: draft.clips.map((clip) => ({ ...clip })),
  };
  let result: RigCompletionResult;
  try {
    result = completeRigInPlace(staged, spec);
  } catch (error) {
    if (!(error instanceof IKHierarchyError)) throw error;
    const before = presetCompatibility(draft, spec);
    return {
      blockedByIK: true,
      createdBones: [],
      mappedBones: [],
      attachedParts: [],
      conflicts: [error.message],
      missingBefore: [...new Set([...before.missingEssential, ...before.missingTracks])],
      missingAfter: before.missingEssential,
      message: `Rig tidak dilengkapi. ${error.message}`,
    };
  }
  draft.bones = staged.bones;
  draft.slots = staged.slots;
  draft.clips = staged.clips;
  if (staged.facing !== undefined) draft.facing = staged.facing;
  return result;
}

function completeRigInPlace(draft: ProjectDoc, spec: PresetClipSpec): RigCompletionResult {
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

  // 7) Repair hierarchy without baking evaluated IK back into FK keys.
  const ensureParent = (role: BoneRole, parentRole: BoneRole) => {
    const bone = roles[role];
    const parent = roles[parentRole];
    if (!bone || !parent || bone.id === parent.id || bone.parentId === parent.id) return;
    if (!reparentBoneInPlacePreservingMotion(draft, bone.id, parent.id)) {
      conflicts.push(
        `Bone ${bone.name} tidak dipindah ke bawah ${parent.name} karena akan membuat lingkaran hierarki.`,
      );
      return;
    }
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
  if (completion.blockedByIK) return { clip: null, completion, message: completion.message };
  const applied = applyPresetClip(draft, spec);
  return {
    clip: applied.clip,
    completion,
    message: `${completion.message} ${applied.message}`,
  };
}
