// Procedural sample artwork (drawn in code, no external assets).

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

const INK = "#142438";
const SKIN = "#ecad7e";
const SHIRT = "#168f90";
const SHIRT_DARK = "#145063";
const PANTS = "#3a4967";
const PANTS_DARK = "#26314a";
const SHOE = "#ff795e";
const HAIR = "#25354f";
const CREAM = "#fff4d6";
const REFLECTOR = "#aef3df";
const HAIR_GLEAM = "#6688aa";
// Far-side pieces use the same materials in shade.
const SKIN_DARK = "#c6876e";
const SHIRT_FAR = "#216675";
const PANTS_FAR = "#2a354e";
const SHOE_FAR = "#c65054";

function shading(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  light: string, base: string, shade: string,
): CanvasGradient {
  const paint = ctx.createLinearGradient(x, y, x + w, y + h);
  paint.addColorStop(0, light);
  paint.addColorStop(0.56, base);
  paint.addColorStop(1, shade);
  return paint;
}

/** Woven expedition patch, sized for jacket and sleeve panels. */
function summitPatch(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 40, size / 40);
  roundedRect(ctx, 0, 0, 40, 40, 9);
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.strokeStyle = REFLECTOR;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(8, 28);
  ctx.lineTo(19, 11);
  ctx.lineTo(25, 21);
  ctx.lineTo(29, 17);
  ctx.lineTo(34, 28);
  ctx.closePath();
  ctx.fillStyle = CREAM;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(29, 10, 3, 0, Math.PI * 2);
  ctx.fillStyle = SHOE;
  ctx.fill();
  ctx.restore();
}

function reflectiveSeam(ctx: CanvasRenderingContext2D, x: number, y: number, width: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + width, y);
  ctx.strokeStyle = REFLECTOR;
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.stroke();
  ctx.restore();
}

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
      ctx.fillStyle = shading(ctx, 38, 10, w - 76, 196, "#40cdb0", SHIRT, SHIRT_DARK);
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
      // Contrast zipper and pull-tab read at small playback scales.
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
      summitPatch(ctx, 66, 76, 36);
      for (const x of [63, 157]) {
        roundedRect(ctx, x, 144, 50, 33, 9);
        ctx.fillStyle = SHIRT_DARK;
        ctx.fill();
        reflectiveSeam(ctx, x + 9, 152, 32);
      }
      // Ribbed hem and belt buckle.
      ctx.fillStyle = SHIRT_DARK;
      ctx.fillRect(46, 196, w - 92, 28);
      ctx.strokeStyle = INK;
      ctx.strokeRect(46, 196, w - 92, 28);
      reflectiveSeam(ctx, 55, 205, w - 110);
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
      ctx.fillStyle = shading(ctx, 38, 62, 165, 158, "#ffdbaf", SKIN, "#c77d68");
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
      // Brushed blue highlights connect the front and profile hair.
      ctx.beginPath();
      ctx.moveTo(w / 2 - 66, 92);
      ctx.quadraticCurveTo(w / 2 - 8, 76, w / 2 + 48, 94);
      ctx.lineWidth = 5;
      ctx.strokeStyle = HAIR_GLEAM;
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
      summitPatch(ctx, 34, 56, 29);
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
      roundedRect(ctx, 23, 64, 33, 62, 8);
      ctx.fillStyle = PANTS_DARK;
      ctx.fill();
      reflectiveSeam(ctx, 30, 75, 19);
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
      ctx.fillStyle = shading(ctx, 18, 218, 90, 40, "#ffac78", SHOE, SHOE_FAR);
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(96, 244, 16, Math.PI * 0.9, Math.PI * 1.9);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      roundedRect(ctx, 12, 254, 100, 16, 8);
      ctx.fillStyle = CREAM;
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
      ctx.fillStyle = shading(ctx, 143, 31, -83, 170, "#40cdb0", SHIRT, SHIRT_DARK);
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
      summitPatch(ctx, 100, 57, 26);
      // The jacket has the same contrast zipper in both views.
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
      ctx.fillStyle = SHIRT_DARK;
      ctx.fillRect(58, 192, 102, 24);
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.strokeRect(58, 192, 102, 24);
      reflectiveSeam(ctx, 65, 200, 88);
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
      ctx.fillStyle = shading(ctx, 166, 47, -108, 150, "#ffdbaf", SKIN, "#c77d68");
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
      // Swept fringe and blue sheen echo the front-view silhouette.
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
      ctx.strokeStyle = HAIR_GLEAM;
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
      if (!far) summitPatch(ctx, 38, 48, 29);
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
      roundedRect(ctx, w / 2 - 29, 82, 33, 54, 8);
      ctx.fillStyle = PANTS_DARK;
      ctx.fill();
      if (!far) reflectiveSeam(ctx, w / 2 - 22, 93, 19);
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
      ctx.fillStyle = far ? SHOE_FAR : shading(ctx, 38, 28, 120, 44, "#ffac78", SHOE, SHOE_FAR);
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(140, 60, 17, Math.PI * 0.85, Math.PI * 1.95);
      ctx.fillStyle = far ? "#d8d8d8" : "#ffffff";
      ctx.fill();
      roundedRect(ctx, 12, 68, 152, 17, 8);
      ctx.fillStyle = far ? "#b9bece" : CREAM;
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

