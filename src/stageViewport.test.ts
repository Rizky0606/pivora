import { describe, expect, it } from "vitest";
import {
  clampStageZoom,
  distanceToSegment,
  MAX_STAGE_BACKING_PIXELS,
  MAX_STAGE_ZOOM,
  MIN_STAGE_ZOOM,
  stageBackingScale,
  pointerToStageDocument,
  zoomStageAtPoint,
} from "./stageViewport";

describe("stage viewport", () => {
  it("clamps zoom to supported limits", () => {
    expect(clampStageZoom(0.01)).toBe(MIN_STAGE_ZOOM);
    expect(clampStageZoom(100)).toBe(MAX_STAGE_ZOOM);
  });

  it("keeps the document point under the cursor stationary while zooming", () => {
    const beforeZoom = 1.5;
    const pan = { x: -30, y: 12 };
    const cursor = { x: 90, y: -40 };
    const before = {
      x: (cursor.x - pan.x) / beforeZoom,
      y: (cursor.y - pan.y) / beforeZoom,
    };
    const next = zoomStageAtPoint(beforeZoom, pan, cursor, 2);
    expect({ x: (cursor.x - next.pan.x) / next.zoom, y: (cursor.y - next.pan.y) / next.zoom }).toEqual(before);
  });

  it("hits points along a bone segment and handles zero-length segments", () => {
    expect(distanceToSegment({ x: 8, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(3);
    expect(distanceToSegment({ x: 13, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(3);
    expect(distanceToSegment({ x: 1, y: 4 }, { x: 0, y: 0 }, { x: 0, y: 0 })).toBe(Math.sqrt(17));
  });

  it("caps backing pixels for high zoom without reducing the requested scale unnecessarily", () => {
    expect(stageBackingScale(1000, 1000, 2)).toBe(2);
    const scale = stageBackingScale(8000, 8000, 4, 2);
    expect(scale).toBeLessThan(4);
    expect(8000 * 8000 * scale * scale * 4).toBeCloseTo(MAX_STAGE_BACKING_PIXELS);
    expect(stageBackingScale(20_000, 100, 2, 2) * 20_000 * 2).toBeLessThanOrEqual(8192);
  });

  it("maps client coordinates through the canvas rect and horizontal flip", () => {
    const rect = { left: 100, top: 50, width: 400, height: 200 };
    expect(pointerToStageDocument({ x: 200, y: 100 }, rect, 800, 400, false)).toEqual({ x: 200, y: 100 });
    expect(pointerToStageDocument({ x: 200, y: 100 }, rect, 800, 400, true)).toEqual({ x: 600, y: 100 });
  });
});
