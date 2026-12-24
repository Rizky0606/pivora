import { uid, type CameraKeyframe, type CameraPose, type Clip, type ProjectDoc } from "./model";

export const DEFAULT_CAMERA: Readonly<CameraPose> = { x: 0, y: 0, zoom: 1 };

/** Camera X/Y are offsets of the camera center, in unmirrored world pixels. */
export function cameraAt(clip: Clip, frame: number): Readonly<CameraPose> {
  const keys = clip.cameraKeys;
  if (!keys?.length) return DEFAULT_CAMERA;
  const t = clip.loop ? ((frame % clip.duration) + clip.duration) % clip.duration : frame;
  let first = keys[0]!;
  let last = first;
  let left: CameraKeyframe | undefined;
  let right: CameraKeyframe | undefined;
  for (const key of keys) {
    if (key.frame === t) return key;
    if (key.frame < first.frame) first = key;
    if (key.frame > last.frame) last = key;
    if (key.frame < t && (!left || key.frame > left.frame)) left = key;
    if (key.frame > t && (!right || key.frame < right.frame)) right = key;
  }
  if (!clip.loop && (!left || !right)) return left ?? right ?? first;
  const from = left ?? last;
  const to = right ?? first;
  if (from === to || from.interp === "step") return from;
  const start = left ? from.frame : from.frame - clip.duration;
  const end = right ? to.frame : to.frame + clip.duration;
  let blend = (t - start) / (end - start);
  if (from.interp === "smooth") blend = blend * blend * (3 - 2 * blend);
  if (from.interp === "easeInOut") blend = -(Math.cos(Math.PI * blend) - 1) / 2;
  const mix = (a: number, b: number) => a + (b - a) * blend;
  return { x: mix(from.x, to.x), y: mix(from.y, to.y), zoom: mix(from.zoom, to.zoom) };
}

export function ensureCameraKey(clip: Clip, frame: number): CameraKeyframe {
  const keys = clip.cameraKeys ??= [];
  const existing = keys.find((key) => key.frame === frame);
  if (existing) return existing;
  const { x, y, zoom } = cameraAt(clip, frame);
  if (!keys.length && frame !== 0) keys.push({ ...DEFAULT_CAMERA, id: uid("kamera"), frame: 0, interp: "linear" });
  const key: CameraKeyframe = { id: uid("kamera"), frame, x, y, zoom, interp: "linear" };
  keys.push(key);
  keys.sort((a, b) => a.frame - b.frame);
  return key;
}

export function applyCameraTransform(ctx: CanvasRenderingContext2D, doc: Pick<ProjectDoc, "width" | "height" | "flipX">, camera: Readonly<CameraPose>) {
  const cx = doc.width / 2, cy = doc.height / 2;
  ctx.translate(cx, cy);
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-cx - (doc.flipX ? -camera.x : camera.x), -cy - camera.y);
}

/** Inverse camera transform after the ordinary stage pointer has undone the mirror. */
export function cameraToWorld(point: { x: number; y: number }, width: number, height: number, camera: Readonly<CameraPose>) {
  const cx = width / 2, cy = height / 2;
  return { x: cx + camera.x + (point.x - cx) / camera.zoom, y: cy + camera.y + (point.y - cy) / camera.zoom };
}
