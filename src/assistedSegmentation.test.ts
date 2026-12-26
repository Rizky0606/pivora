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

  it("registers a scaled mask over a nonzero-origin source crop", () => {
    const mask = {
      width: 4,
      height: 3,
      data: new Float32Array([
        0, 0, 0, 0,
        0.49, 0.5, 0.9, 0,
        0, 0, 0, 0,
      ]),
    };
    const sourceWidth = 10;
    const sourceHeight = 8;
    const bounds = foregroundBounds(mask, sourceWidth, sourceHeight);
    expect(bounds).toEqual({ x: 2, y: 3, width: 5, height: 2 });

    const crop = { x: bounds!.x - 1, y: bounds!.y - 1, width: bounds!.width + 2, height: bounds!.height + 2 };
    const pixels = new Uint8ClampedArray(crop.width * crop.height * 4);
    for (let i = 0; i < crop.width * crop.height; i += 1) {
      pixels.set([i + 1, 100 + i, 200 - i, 80 + (i % 3) * 50], i * 4);
    }
    const expected = [...pixels];
    const foregroundByRow = ["0000000", "0111110", "0111110", "0000000"];
    for (let y = 0; y < crop.height; y += 1) {
      for (let x = 0; x < crop.width; x += 1) {
        if (foregroundByRow[y]![x] !== "1") expected[(y * crop.width + x) * 4 + 3] = 0;
      }
    }

    expect(applyForegroundMask(pixels, crop, mask, sourceWidth, sourceHeight)).toBe(true);
    expect([...pixels]).toEqual(expected);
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
