import {
  effectiveSequenceFrames,
  effectiveSpriteAssetId,
  meshWorldBasis,
  restBoneWorldPoses,
  sequenceAt,
  slotWorld,
  type DrawItem,
} from "./animationEvaluator";
import { activeClip, type ArtworkSource, type Asset, type CameraPose, type MeshAttachment, type MeshPoint, type ProjectDoc, type SeqFrame } from "./model";
import { createRenderScene } from "./renderScene";
import { applyCameraTransform, DEFAULT_CAMERA } from "./sceneCamera";

export type ImageSource = HTMLImageElement | HTMLCanvasElement;

/** Draw a registered artwork source in the stage's camera/mirror coordinate space. */
export function drawArtworkReference(
  ctx: CanvasRenderingContext2D,
  source: ArtworkSource,
  image: ImageSource,
  doc: Pick<ProjectDoc, "width" | "height" | "flipX">,
  camera: Readonly<CameraPose> | null,
  opacity: number,
): void {
  const width = "naturalWidth" in image ? image.naturalWidth : image.width;
  const height = "naturalHeight" in image ? image.naturalHeight : image.height;
  if (width <= 0 || height <= 0 || source.scale <= 0 || opacity <= 0) return;

  ctx.save();
  if (camera) applyCameraTransform(ctx, doc, camera);
  if (doc.flipX) {
    ctx.translate(doc.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.globalAlpha = Math.min(1, opacity);
  ctx.drawImage(image, source.x, source.y, width * source.scale, height * source.scale);
  ctx.restore();
}

export interface DrawOptions {
  onionSkin: boolean;
  onionOpacity: number;
  background: boolean;
  camera?: Readonly<CameraPose> | null;
  items?: readonly DrawItem[];
  previewCel?: { slotId: string; assetId: string; frameId: string; image: ImageSource };
  /** Draw an unanimated assembly ghost behind the current scene. */
  restPoseGhost?: boolean;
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

function drawRestPoseGhost(
  ctx: CanvasRenderingContext2D,
  doc: ProjectDoc,
  frame: number,
  images: Map<string, ImageSource>,
  opacity: number,
): void {
  if (opacity <= 0) return;
  const clip = activeClip(doc);
  const poses = restBoneWorldPoses(doc);
  const assetById = new Map(doc.assets.map((asset) => [asset.id, asset]));
  const slots = [...doc.slots].sort((a, b) => a.z - b.z);
  for (const slot of slots) {
    if (!slot.visible) continue;
    let asset: Asset | undefined;
    let sequenceIndex: number | null = null;
    let sequenceFrames: SeqFrame[] | null = null;
    if (slot.attachment.kind === "sequence") {
      sequenceFrames = effectiveSequenceFrames(clip, slot);
      const hit = sequenceAt(sequenceFrames ?? [], frame, slot.attachment.loop);
      if (!hit) continue;
      asset = assetById.get(hit.assetId);
      sequenceIndex = hit.index;
    } else {
      asset = assetById.get(effectiveSpriteAssetId(clip, slot, frame) ?? slot.attachment.assetId);
    }
    if (!asset) continue;
    const image = images.get(asset.id);
    if (!image) continue;
    const world = slotWorld(slot, poses);
    const exposure = sequenceIndex === null ? undefined : sequenceFrames?.[sequenceIndex];
    if (slot.attachment.kind === "mesh") {
      const mesh = slot.attachment.vertices.map((vertex) => {
        const basis = meshWorldBasis(slot, asset, vertex, poses, poses);
        return {
          x: basis.x + basis.xx * vertex.x + basis.yx * vertex.y,
          y: basis.y + basis.xy * vertex.x + basis.yy * vertex.y,
        };
      });
      drawMesh(ctx, slot.attachment, mesh, image, slot.opacity * opacity);
    } else {
      drawItem(ctx, {
        slot,
        asset,
        x: world.x,
        y: world.y,
        rotation: world.rotation,
        sequenceIndex,
        sequenceFrames,
      }, asset, image, opacity, exposure?.offsetX ?? 0, exposure?.offsetY ?? 0);
    }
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
  const scene = createRenderScene(doc, frame, {
    camera: options.camera,
    items: options.items,
    includeBackgroundLayer: options.background,
  });
  if (options.background && scene.background) {
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = scene.background;
    ctx.fillRect(0, 0, scene.width, scene.height);
    ctx.restore();
  }
  const layer = options.background ? scene.backgroundLayer : undefined;
  const backdrop = layer && images.get(layer.asset.id);
  if (layer && backdrop && layer.opacity > 0) {
    const { asset } = layer;
    const scale = layer.fit === "cover" ? Math.max(scene.width / asset.width, scene.height / asset.height)
      : Math.min(scene.width / asset.width, scene.height / asset.height);
    const width = layer.fit === "stretch" ? scene.width : asset.width * scale;
    const height = layer.fit === "stretch" ? scene.height : asset.height * scale;
    ctx.save();
    ctx.globalAlpha = layer.opacity;
    ctx.drawImage(backdrop, (scene.width - width) / 2, (scene.height - height) / 2, width, height);
    ctx.restore();
  }

  const camera = scene.camera;
  const cameraActive = camera && (camera.x !== DEFAULT_CAMERA.x || camera.y !== DEFAULT_CAMERA.y || camera.zoom !== DEFAULT_CAMERA.zoom);
  if (cameraActive) {
    ctx.save();
    applyCameraTransform(ctx, scene, camera);
  }
  const assetById = options.onionSkin ? new Map(doc.assets.map((a) => [a.id, a])) : null;
  const items = scene.items;
  if (scene.flipX) {
    // Mirror around the stage centre: facing right becomes facing left.
    // Draw order is unchanged, so near limbs stay in front of far limbs.
    ctx.save();
    ctx.translate(scene.width, 0);
    ctx.scale(-1, 1);
  }
  if (options.restPoseGhost) drawRestPoseGhost(ctx, doc, frame, images, 0.5);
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
  if (scene.flipX) ctx.restore();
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
