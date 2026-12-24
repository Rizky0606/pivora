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
