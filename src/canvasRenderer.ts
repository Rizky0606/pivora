import { evaluate, type DrawItem } from "./animationEvaluator";
import { activeClip, type Asset, type CameraPose, type MeshAttachment, type MeshPoint, type ProjectDoc } from "./model";
import { applyCameraTransform, cameraAt, DEFAULT_CAMERA } from "./sceneCamera";

export type ImageSource = HTMLImageElement | HTMLCanvasElement;

export interface DrawOptions {
  onionSkin: boolean;
  onionOpacity: number;
  background: boolean;
  camera?: Readonly<CameraPose> | null;
  items?: readonly DrawItem[];
  previewCel?: { slotId: string; assetId: string; frameId: string; image: ImageSource };
}

function drawMesh(
  ctx: CanvasRenderingContext2D,
  { vertices, triangles }: MeshAttachment,
  mesh: readonly MeshPoint[],
  image: ImageSource,
  opacity: number,
): void {
  const alpha = Math.min(1, Math.max(0, opacity));
  if (alpha === 0) return;
  for (const [i, j, k] of triangles) {
    const a = mesh[i]!;
    const b = mesh[j]!;
    const c = mesh[k]!;
    const uvA = vertices[i]!;
    const uvB = vertices[j]!;
    const uvC = vertices[k]!;
    const u1 = uvB.u - uvA.u;
    const v1 = uvB.v - uvA.v;
    const u2 = uvC.u - uvA.u;
    const v2 = uvC.v - uvA.v;
    const det = u1 * v2 - v1 * u2;
    const x1 = b.x - a.x;
    const y1 = b.y - a.y;
    const x2 = c.x - a.x;
    const y2 = c.y - a.y;
    const area = x1 * y2 - y1 * x2;
    if (!Number.isFinite(det) || det === 0 || !Number.isFinite(area) || area === 0) continue;
    // Solve the affine map from the UV edges to the deformed world edges.
    const xx = (x1 * v2 - x2 * v1) / det;
    const xy = (y1 * v2 - y2 * v1) / det;
    const yx = (x2 * u1 - x1 * u2) / det;
    const yy = (y2 * u1 - y1 * u2) / det;
    const x = a.x - xx * uvA.u - yx * uvA.v;
    const y = a.y - xy * uvA.u - yy * uvA.v;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.closePath();
    ctx.clip();
    ctx.transform(xx, xy, yx, yy, x, y);
    ctx.globalAlpha = alpha;
    ctx.drawImage(image, 0, 0, 1, 1);
    ctx.restore();
  }
}

function drawItem(
  ctx: CanvasRenderingContext2D,
  item: DrawItem,
  asset: Asset,
  image: ImageSource,
  alphaScale: number,
  offsetX: number,
  offsetY: number,
): void {
  const { slot } = item;
  ctx.save();
  ctx.translate(item.x, item.y);
  ctx.rotate((item.rotation * Math.PI) / 180);
  ctx.scale(slot.scaleX, slot.scaleY);
  ctx.globalAlpha = Math.min(1, Math.max(0, slot.opacity * alphaScale));
  ctx.drawImage(
    image,
    offsetX - slot.pivotX * asset.width,
    offsetY - slot.pivotY * asset.height,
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
  const layer = options.background ? doc.backgroundLayer : undefined;
  const backdrop = layer && images.get(layer.assetId);
  if (layer && backdrop && layer.opacity > 0) {
    const asset = doc.assets.find((item) => item.id === layer.assetId);
    if (asset) {
      const scale = layer.fit === "cover" ? Math.max(doc.width / asset.width, doc.height / asset.height)
        : Math.min(doc.width / asset.width, doc.height / asset.height);
      const width = layer.fit === "stretch" ? doc.width : asset.width * scale;
      const height = layer.fit === "stretch" ? doc.height : asset.height * scale;
      ctx.save();
      ctx.globalAlpha = layer.opacity;
      ctx.drawImage(backdrop, (doc.width - width) / 2, (doc.height - height) / 2, width, height);
      ctx.restore();
    }
  }

  const camera = options.camera === undefined ? cameraAt(activeClip(doc), frame) : options.camera;
  const cameraActive = camera && (camera.x !== DEFAULT_CAMERA.x || camera.y !== DEFAULT_CAMERA.y || camera.zoom !== DEFAULT_CAMERA.zoom);
  if (cameraActive) {
    ctx.save();
    applyCameraTransform(ctx, doc, camera);
  }
  const assetById = options.onionSkin ? new Map(doc.assets.map((a) => [a.id, a])) : null;
  const items = options.items ?? evaluate(doc, frame);
  if (doc.flipX) {
    // Mirror around the stage centre: facing right becomes facing left.
    // Draw order is unchanged, so near limbs stay in front of far limbs.
    ctx.save();
    ctx.translate(doc.width, 0);
    ctx.scale(-1, 1);
  }
  for (const item of items) {
    const exposure = item.sequenceIndex === null ? undefined : item.sequenceFrames?.[item.sequenceIndex];
    const offsetX = exposure?.offsetX ?? 0;
    const offsetY = exposure?.offsetY ?? 0;
    if (
      assetById &&
      item.slot.attachment.kind === "sequence" &&
      item.sequenceIndex !== null &&
      item.sequenceFrames
    ) {
      const frames = item.sequenceFrames;
      const idx = item.sequenceIndex;
      const prev = frames[idx - 1] ?? (item.slot.attachment.loop ? frames[frames.length - 1] : undefined);
      const next = frames[idx + 1] ?? (item.slot.attachment.loop ? frames[0] : undefined);
      for (const neighbor of [prev, next]) {
        if (!neighbor) continue;
        const neighborX = neighbor.offsetX ?? 0;
        const neighborY = neighbor.offsetY ?? 0;
        if (neighbor.assetId === item.asset.id && neighborX === offsetX && neighborY === offsetY) continue;
        const neighborAsset = assetById.get(neighbor.assetId);
        const neighborImage = images.get(neighbor.assetId);
        if (neighborAsset && neighborImage) {
          drawItem(ctx, item, neighborAsset, neighborImage, options.onionOpacity, neighborX, neighborY);
        }
      }
    }
    const preview = options.previewCel;
    const image = preview && preview.slotId === item.slot.id && preview.assetId === item.asset.id && preview.frameId === exposure?.id
      ? preview.image
      : images.get(item.asset.id);
    if (image) {
      const { attachment } = item.slot;
      if (attachment.kind === "mesh") {
        if (item.mesh) drawMesh(ctx, attachment, item.mesh, image, item.slot.opacity);
      } else {
        drawItem(ctx, item, item.asset, image, 1, offsetX, offsetY);
      }
    }
  }
  if (doc.flipX) ctx.restore();
  if (cameraActive) ctx.restore();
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
