export interface SilhouetteAnalysis {
  referencePixels: number;
  artworkPixels: number;
  overlapPixels: number;
  missingPixels: number;
  extraPixels: number;
  unionPixels: number;
  iou: number;
  seamPixels: number;
}

export function analyzeSilhouette(
  reference: ImageData,
  artwork: ImageData,
  alphaThreshold = 1,
): SilhouetteAnalysis {
  if (
    !Number.isInteger(reference.width)
    || !Number.isInteger(reference.height)
    || reference.width <= 0
    || reference.height <= 0
  ) {
    throw new RangeError("Image dimensions must be positive integers");
  }
  if (reference.width !== artwork.width || reference.height !== artwork.height) {
    throw new RangeError("Reference and artwork dimensions must match");
  }
  if (!Number.isInteger(alphaThreshold) || alphaThreshold < 1 || alphaThreshold > 255) {
    throw new RangeError("alphaThreshold must be an integer from 1 to 255");
  }

  const { width, height } = reference;
  const referenceData = reference.data;
  const artworkData = artwork.data;
  const rowStride = width * 4;
  let referencePixels = 0;
  let artworkPixels = 0;
  let overlapPixels = 0;
  let missingPixels = 0;
  let extraPixels = 0;
  let seamPixels = 0;

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * rowStride;
    for (let x = 0; x < width; x += 1) {
      const offset = rowOffset + x * 4;
      const referenceOpaque = referenceData[offset + 3]! >= alphaThreshold;
      const artworkOpaque = artworkData[offset + 3]! >= alphaThreshold;

      if (referenceOpaque) referencePixels += 1;
      if (artworkOpaque) artworkPixels += 1;
      if (referenceOpaque && artworkOpaque) {
        overlapPixels += 1;
      } else if (referenceOpaque) {
        missingPixels += 1;
        if (
          x > 0
          && x < width - 1
          && y > 0
          && y < height - 1
          && referenceData[offset - 4 + 3]! >= alphaThreshold
          && referenceData[offset + 4 + 3]! >= alphaThreshold
          && referenceData[offset - rowStride + 3]! >= alphaThreshold
          && referenceData[offset + rowStride + 3]! >= alphaThreshold
        ) {
          seamPixels += 1;
        }
      } else if (artworkOpaque) {
        extraPixels += 1;
      }
    }
  }

  const unionPixels = referencePixels + extraPixels;
  return {
    referencePixels,
    artworkPixels,
    overlapPixels,
    missingPixels,
    extraPixels,
    unionPixels,
    iou: unionPixels === 0 ? 1 : overlapPixels / unionPixels,
    seamPixels,
  };
}
