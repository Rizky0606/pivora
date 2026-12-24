import type { BrushMode } from "@mediapipe/tasks-vision";
import type { SliceRect } from "./model";

// Keep this version matched to @mediapipe/tasks-vision in the lockfile.
const WASM_ROOT = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm";
// InteractiveSegmenter 1.5 uses the split encoder/decoder MagicTouch bundle.
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/interactive_segmenter_v2/magic_touch/int8/1/interactive_segmentation.task";
const MAX_INFERENCE_EDGE = 768;
const FOREGROUND_THRESHOLD = 0.5;
// MediaPipe declares BrushMode in its types, but the browser bundle does not export it.
const POSITIVE_BRUSH: BrushMode = 1;

interface Point {
  x: number;
  y: number;
}

interface ForegroundMask {
  width: number;
  height: number;
  data: Float32Array;
}

export interface AssistedCut {
  rect: SliceRect;
  canvas: HTMLCanvasElement;
}

export interface AssistedSegmenter {
  cutAt(image: HTMLImageElement, point: Point): AssistedCut | null;
  close(): void;
}

// Convert mask edges to the source-pixel centers sampled below. Keeping this
// transform identical for the crop and mask preserves source registration.
export function foregroundBounds(mask: ForegroundMask, sourceWidth: number, sourceHeight: number): SliceRect | null {
  let left = mask.width;
  let top = mask.height;
  let right = 0;
  let bottom = 0;
  for (let y = 0; y < mask.height; y += 1) {
    for (let x = 0; x < mask.width; x += 1) {
      if (!(mask.data[y * mask.width + x]! >= FOREGROUND_THRESHOLD)) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + 1);
      bottom = Math.max(bottom, y + 1);
    }
  }
  if (right <= left || bottom <= top) return null;
  const sourceEdge = (edge: number, from: number, to: number) => Math.ceil((edge * to) / from - 0.5);
  const x = sourceEdge(left, mask.width, sourceWidth);
  const y = sourceEdge(top, mask.height, sourceHeight);
  const width = sourceEdge(right, mask.width, sourceWidth) - x;
  const height = sourceEdge(bottom, mask.height, sourceHeight) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

export function applyForegroundMask(
  pixels: Uint8ClampedArray, rect: SliceRect, mask: ForegroundMask, sourceWidth: number, sourceHeight: number,
): boolean {
  let visible = false;
  for (let y = 0; y < rect.height; y += 1) {
    const row = Math.floor(((rect.y + y + 0.5) * mask.height) / sourceHeight) * mask.width;
    for (let x = 0; x < rect.width; x += 1) {
      const alpha = (y * rect.width + x) * 4 + 3;
      const mx = Math.floor(((rect.x + x + 0.5) * mask.width) / sourceWidth);
      if (!(mask.data[row + mx]! >= FOREGROUND_THRESHOLD)) pixels[alpha] = 0;
      else if (pixels[alpha] !== 0) visible = true;
    }
  }
  return visible;
}

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Kanvas 2D tidak tersedia.");
  return ctx;
}

function makeCut(image: HTMLImageElement, mask: ForegroundMask): AssistedCut | null {
  const w = image.naturalWidth;
  const h = image.naturalHeight;
  const rect = foregroundBounds(mask, w, h);
  if (!rect) return null;
  const { x, y, width, height } = rect;
  const canvas = makeCanvas(width, height);
  const ctx = context2d(canvas);
  ctx.drawImage(image, x, y, width, height, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height);
  if (!applyForegroundMask(pixels.data, rect, mask, w, h)) return null;
  ctx.putImageData(pixels, 0, 0);
  return { rect, canvas };
}

export async function loadAssistedSegmenter(): Promise<AssistedSegmenter> {
  if (typeof WebAssembly === "undefined") throw new Error("WebAssembly tidak tersedia.");
  const { FilesetResolver, InteractiveSegmenter } = await import("@mediapipe/tasks-vision");
  const fileset = await FilesetResolver.forVisionTasks(WASM_ROOT);
  const segmenter = await InteractiveSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
  });
  let currentImage: HTMLImageElement | undefined;
  return {
    cutAt(image, point) {
      const w = image.naturalWidth;
      const h = image.naturalHeight;
      if (currentImage !== image) {
        const scale = MAX_INFERENCE_EDGE / Math.max(w, h);
        if (scale < 1) {
          const input = makeCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
          context2d(input).drawImage(image, 0, 0, input.width, input.height);
          segmenter.setImage(input);
        } else {
          segmenter.setImage(image);
        }
        currentImage = image;
      }
      const mask = segmenter.segment([{
        brushMode: POSITIVE_BRUSH,
        point: [{ x: (point.x + 0.5) / w, y: (point.y + 0.5) / h }],
        isCompleted: true,
      }]);
      try {
        return makeCut(image, { width: mask.width, height: mask.height, data: mask.getAsFloat32Array() });
      } finally {
        mask.close();
      }
    },
    close() {
      currentImage = undefined;
      segmenter.close();
    },
  };
}
