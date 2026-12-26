import { describe, expect, it } from "vitest";
import { analyzeSilhouette } from "./visualQa";

function imageData(width: number, height: number, opaquePixels: readonly number[] = [], alpha = 255): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (const pixel of opaquePixels) data[pixel * 4 + 3] = alpha;
  return { width, height, data } as ImageData;
}

describe("silhouette analysis", () => {
  it("reports identical masks and treats alpha at the default threshold as opaque", () => {
    const image = imageData(3, 2, [0, 2, 4], 1);

    expect(analyzeSilhouette(image, image)).toEqual({
      referencePixels: 3,
      artworkPixels: 3,
      overlapPixels: 3,
      missingPixels: 0,
      extraPixels: 0,
      unionPixels: 3,
      iou: 1,
      seamPixels: 0,
    });
  });

  it("counts missing, extra, overlapping, and union pixels", () => {
    const reference = imageData(3, 2, [0, 1]);
    const artwork = imageData(3, 2, [1, 2]);

    expect(analyzeSilhouette(reference, artwork)).toEqual({
      referencePixels: 2,
      artworkPixels: 2,
      overlapPixels: 1,
      missingPixels: 1,
      extraPixels: 1,
      unionPixels: 3,
      iou: 1 / 3,
      seamPixels: 0,
    });
  });

  it("counts only interior missing pixels enclosed by opaque reference neighbors", () => {
    const allPixels = Array.from({ length: 25 }, (_, pixel) => pixel);
    const reference = imageData(5, 5, allPixels);
    const artwork = imageData(5, 5, allPixels.filter((pixel) => pixel !== 0 && pixel !== 12));

    expect(analyzeSilhouette(reference, artwork).seamPixels).toBe(1);
  });

  it("rejects mismatched or non-positive dimensions", () => {
    expect(() => analyzeSilhouette(imageData(2, 1), imageData(1, 2))).toThrow(/dimensions must match/i);
    expect(() => analyzeSilhouette(imageData(0, 2), imageData(0, 2))).toThrow(/positive integers/i);
  });

  it("rejects thresholds outside the integer range 1 through 255", () => {
    const image = imageData(1, 1);
    for (const threshold of [0, 256, 1.5, Number.NaN]) {
      expect(() => analyzeSilhouette(image, image, threshold)).toThrow(/alphaThreshold/i);
    }
  });
});
