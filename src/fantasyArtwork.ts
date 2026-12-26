import { decodeImageUrl } from "./imageLimits";
import { PROCEDURAL_SIZES } from "./sampleArtwork";

const PREFIX = "fantasy-";
export const FANTASY_EXTRAS = {
  cape: { width: 325, height: 450 },
  mantle: { width: 225, height: 112 },
  sword: { width: 101, height: 370 },
} as const;

export const fantasyId = (part: string) => `${PREFIX}${part}`;
export const isFantasyArtwork = (id: string) => id.startsWith(PREFIX);
export const artworkPart = (id: string) => isFantasyArtwork(id) ? id.slice(PREFIX.length) : id;

let pendingSheet: Promise<HTMLImageElement> | undefined;
function loadSheet(): Promise<HTMLImageElement> {
  return pendingSheet ??= decodeImageUrl(
    `${import.meta.env.BASE_URL}pivora-fantasy-sheet.png`,
    "Gambar sheet fantasi bawaan gagal dimuat.",
  ).catch((error: unknown) => {
    pendingSheet = undefined;
    throw error;
  });
}

function canvasFor(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** The assembly reference is intentionally excluded from all usable artwork. */
export async function fantasyPartsSheet(): Promise<HTMLCanvasElement> {
  const image = await loadSheet();
  const canvas = canvasFor(880, image.naturalHeight);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
  return canvas;
}

type Rect = readonly [x: number, y: number, w: number, h: number];

export function fantasyArtworkSize(part: string) {
  if (Object.hasOwn(FANTASY_EXTRAS, part)) return FANTASY_EXTRAS[part as keyof typeof FANTASY_EXTRAS];
  return Object.hasOwn(PROCEDURAL_SIZES, part) ? PROCEDURAL_SIZES[part] : undefined;
}

const ROOT_CROPS = {
  faceBase: [135, 42, 102, 158],
  hairRear: [284, 28, 150, 152],
  fringe: [442, 39, 139, 138],
  ear: [98, 101, 27, 37],
  torso: [353, 175, 131, 172],
  pelvis: [372, 346, 105, 67],
  cape: [524, 279, 182, 249],
  mantle: [515, 185, 146, 76],
  sword: [246, 215, 87, 296],
  arm: [687, 219, 52, 100],
  armFar: [768, 218, 54, 94],
  fore: [707, 318, 86, 99],
  foreFar: [789, 314, 76, 94],
  hand: [741, 392, 55, 85],
  handFar: [809, 380, 58, 75],
  fist: [140, 384, 63, 92],
  thigh: [445, 404, 68, 146],
  thighFar: [335, 406, 75, 144],
  bootShaft: [448, 550, 66, 133],
  bootShaftFar: [312, 550, 74, 134],
  bootToe: [450, 658, 100, 65],
  bootToeFar: [312, 658, 73, 78],
  eyeLeft: [704, 87, 37, 28],
  eyeRight: [759, 87, 31, 29],
  browLeft: [699, 69, 48, 18],
  browRight: [761, 69, 34, 18],
  nose: [746, 112, 23, 25],
  openMouth: [721, 139, 45, 27],
} satisfies Record<string, Rect>;

export async function makeFantasyCanvas(id: string): Promise<HTMLCanvasElement> {
  const image = await loadSheet();
  const part = artworkPart(id);
  const far = part.endsWith("Far");
  const kind = far ? part.slice(0, -3) : part;
  const side = kind.startsWith("side") || kind.startsWith("faceSide");
  const size = fantasyArtworkSize(part);
  if (!size) throw new Error(`Potongan contoh tidak ditemukan: ${part}`);
  const { width: w, height: h } = size;
  const canvas = canvasFor(w, h);
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  const draw = (crop: keyof typeof ROOT_CROPS, x: number, y: number, width: number, height: number) => {
    ctx.drawImage(image, ...ROOT_CROPS[crop], x, y, width, height);
  };
  switch (kind) {
    case "head":
    case "sideHead": {
      const y = side ? 10 : 0;
      draw("hairRear", 25, y + 6, 172, 174);
      draw("faceBase", 58, y + 45, 120, 176);
      draw("ear", 59, y + 107, 25, 35);
      draw("fringe", 44, y + 8, 152, 144);
      break;
    }
    case "torso":
    case "sideTorso":
      draw("pelvis", 43, side ? 203 : 214, w - 86, side ? 83 : 89);
      draw("torso", side ? 41 : 11, side ? 0 : 6, side ? 145 : 250, side ? 234 : 241);
      break;
    case "armUpper":
    case "sideArmUpper":
      draw(far ? "armFar" : "arm", 6, -12, w - 12, h + 22);
      break;
    case "armFore":
    case "sideArmFore":
      draw(far ? "foreFar" : "fore", 5, -5, w - 10, h + 17);
      break;
    case "handOpen":
    case "sideHandOpen": {
      const pivot = w * (side ? 0.42 : 0.5);
      draw(far ? "handFar" : "hand", pivot - 31, -1, 76, h - 2);
      break;
    }
    case "handFist":
    case "sideHandFist": {
      const pivot = w * (side ? 0.42 : 0.5);
      draw("fist", pivot - 31, 2, 75, h - 5);
      break;
    }
    case "leg":
      draw("thigh", 15, -12, 86, 170);
      draw("bootShaft", 12, 133, 80, 112);
      draw("bootToe", 15, 218, 96, 55);
      break;
    case "sideThigh":
      draw(far ? "thighFar" : "thigh", 10, -13, w - 20, h + 17);
      break;
    case "sideShin":
      draw(far ? "bootShaftFar" : "bootShaft", 12, -9, w - 24, h + 10);
      break;
    case "sideFoot":
      draw(far ? "bootToeFar" : "bootToe", 14, 14, w - (far ? 28 : 22), 73);
      break;
    case "cape":
    case "mantle":
      draw(kind, 0, 0, w, h);
      break;
    case "sword":
      // Exclude the neighboring scabbard from the blade's rectangular crop.
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w, 0);
      ctx.lineTo(w, h);
      ctx.lineTo(w * 0.19, h);
      ctx.lineTo(w * 0.19, h * 0.40);
      ctx.lineTo(0, h * 0.40);
      ctx.closePath();
      ctx.clip();
      draw("sword", 0, 0, w, h);
      break;
    default: {
      if (!kind.startsWith("face")) throw new Error(`Tidak ada registrasi untuk ${kind}`);
      const dy = side ? 10 : 0;
      const blink = kind.endsWith("Kedip");
      const open = kind.endsWith("Kaget") || kind.endsWith("Lebar") || kind.endsWith("Semangat");
      draw("browLeft", 91, dy + 104, 29, 9);
      draw("browRight", 133, dy + 105, 24, 9);
      if (blink) {
        ctx.strokeStyle = "#3a2531";
        ctx.lineWidth = 2.5;
        ctx.lineCap = "round";
        for (const x of [94, 134]) {
          ctx.beginPath();
          ctx.moveTo(x, dy + 124);
          ctx.quadraticCurveTo(x + 10, dy + 131, x + 21, dy + 123);
          ctx.stroke();
        }
      } else {
        draw("eyeLeft", 88, dy + 113, 34, 26);
        draw("eyeRight", 129, dy + 114, 30, 25);
      }
      draw("nose", 124, dy + 134, 16, 18);
      if (open) draw("openMouth", 109, dy + 151, 33, kind.endsWith("Kaget") ? 19 : 15);
      else {
        ctx.strokeStyle = "#713d44";
        ctx.lineWidth = 2.3;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(116, dy + 156);
        ctx.quadraticCurveTo(125, dy + 162, 136, dy + 154);
        ctx.stroke();
      }
    }
  }
  return canvas;
}
