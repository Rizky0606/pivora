import { describe, expect, it } from "vitest";
import { applyForegroundMask, foregroundBounds } from "./assistedSegmentation";

describe("assisted segmentation cutouts", () => {
  it("maps a lower-resolution selection back to source pixels without shifting it", () => {
    const mask = { width: 3, height: 2, data: new Float32Array([0, 0.2, 0, 0, 0.5, 1]) };
    expect(foregroundBounds(mask, 7, 5)).toEqual({ x: 2, y: 2, width: 5, height: 3 });
  });

  it("clears the background inside the crop without changing selected source pixels", () => {
    const mask = { width: 3, height: 1, data: new Float32Array([0.6, 0.4, 0.7]) };
    const rect = { x: 0, y: 0, width: 5, height: 1 };
    const pixels = new Uint8ClampedArray([
      12, 24, 48, 255,
      13, 26, 52, 200,
      14, 28, 56, 255,
      15, 30, 60, 0,
      16, 32, 64, 128,
    ]);
    expect(applyForegroundMask(pixels, rect, mask, 5, 1)).toBe(true);
    expect([...pixels]).toEqual([
      12, 24, 48, 255,
      13, 26, 52, 200,
      14, 28, 56, 0,
      15, 30, 60, 0,
      16, 32, 64, 128,
    ]);
  });

  it("rejects both an empty mask and one that only covers transparent source pixels", () => {
    const empty = { width: 2, height: 1, data: new Float32Array([0.2, 0]) };
    expect(foregroundBounds(empty, 2, 1)).toBeNull();

    const transparent = { width: 2, height: 1, data: new Float32Array([1, 0]) };
    expect(applyForegroundMask(
      new Uint8ClampedArray([0, 0, 0, 0]),
      { x: 0, y: 0, width: 1, height: 1 },
      transparent, 2, 1,
    )).toBe(false);
  });
});
