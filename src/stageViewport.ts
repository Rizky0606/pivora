export interface StagePoint {
  x: number;
  y: number;
}

export interface StagePan {
  x: number;
  y: number;
}

export interface StageRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const MIN_STAGE_ZOOM = 0.1;
export const MAX_STAGE_ZOOM = 32;
export const MAX_STAGE_BACKING_PIXELS = 16_000_000;
export const MAX_STAGE_BACKING_EDGE = 8192;

export function stageBackingScale(
  width: number,
  height: number,
  requestedScale: number,
  devicePixelRatio = 1,
): number {
  return Math.min(
    requestedScale,
    Math.sqrt(MAX_STAGE_BACKING_PIXELS / (width * height)) / devicePixelRatio,
    MAX_STAGE_BACKING_EDGE / width / devicePixelRatio,
    MAX_STAGE_BACKING_EDGE / height / devicePixelRatio,
  );
}

export function distanceToSegment(point: StagePoint, start: StagePoint, end: StagePoint): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0
    ? 0
    : Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}

export function clampStageZoom(zoom: number): number {
  return Math.max(MIN_STAGE_ZOOM, Math.min(MAX_STAGE_ZOOM, zoom));
}

/** Keeps the same document point under a viewport-relative cursor while zooming. */
export function zoomStageAtPoint(
  zoom: number,
  pan: StagePan,
  cursorFromCenter: StagePoint,
  factor: number,
): { zoom: number; pan: StagePan } {
  const nextZoom = clampStageZoom(zoom * factor);
  const ratio = nextZoom / zoom;
  return {
    zoom: nextZoom,
    pan: {
      x: cursorFromCenter.x - (cursorFromCenter.x - pan.x) * ratio,
      y: cursorFromCenter.y - (cursorFromCenter.y - pan.y) * ratio,
    },
  };
}

export function pointerToStageDocument(
  client: StagePoint,
  rect: StageRect,
  width: number,
  height: number,
  flipX: boolean,
): StagePoint {
  const rawX = ((client.x - rect.left) / rect.width) * width;
  return {
    x: flipX ? width - rawX : rawX,
    y: ((client.y - rect.top) / rect.height) * height,
  };
}
