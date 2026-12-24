import * as gifenc from 'gifenc';
import type { ExportQuality } from './motionEncoder';

// Vite resolves the ESM entry for workers; Node may expose only the CommonJS default.
const { applyPalette, GIFEncoder, quantize } = typeof gifenc.GIFEncoder === "function" ? gifenc : gifenc.default;

export type GifFrameRequest = {
  rgba: ArrayBuffer;
  width: number;
  height: number;
  first: boolean;
  delay: number;
  transparent: boolean;
  loop: boolean;
  quality: ExportQuality;
  byteBudget: number;
};

export type GifFrameResponse = { bytes: ArrayBuffer } | { error: string };

const PALETTE_SIZE = { compact: 64, balanced: 128, high: 256 } as const;

function indexFrame(rgba: Uint8Array, maxColors: number, transparent: boolean) {
  const format = 'rgb444';
  if (!transparent) {
    const palette = quantize(rgba, maxColors, { format });
    return { palette, indices: applyPalette(rgba, palette, format) };
  }

  const pixels = new Uint32Array(rgba.buffer);
  const isOpaque = (index: number) => rgba[4 * index + 3]! >= 128;
  let opaqueCount = 0;
  for (let i = 0; i < pixels.length; i++) if (isOpaque(i)) opaqueCount++;
  if (!opaqueCount) return { palette: [[0, 0, 0]], indices: new Uint8Array(pixels.length) };

  // Exclude hidden RGB from quantization. Index zero is reserved even in fully
  // opaque frames so disposal consistently clears to the transparent background.
  let colors = rgba;
  if (opaqueCount !== pixels.length) {
    const opaque = new Uint32Array(opaqueCount);
    for (let i = 0, j = 0; i < pixels.length; i++) if (isOpaque(i)) opaque[j++] = pixels[i]!;
    colors = new Uint8Array(opaque.buffer);
  }
  const palette = quantize(colors, maxColors - 1, { format });
  const opaqueIndices = applyPalette(colors, palette, format);
  palette.unshift([0, 0, 0]);
  if (opaqueCount === pixels.length) {
    for (let i = 0; i < opaqueIndices.length; i++) opaqueIndices[i] = opaqueIndices[i]! + 1;
    return { palette, indices: opaqueIndices };
  }
  const indices = new Uint8Array(pixels.length);
  for (let i = 0, j = 0; i < pixels.length; i++) if (isOpaque(i)) indices[i] = opaqueIndices[j++]! + 1;
  return { palette, indices };
}

export function createGifFrameCodec() {
  const encoder = GIFEncoder({ auto: false, initialCapacity: 0 });
  const stream = encoder.stream;
  const { writeByte, writeBytes, writeBytesView } = stream;
  let remaining = 0;
  const consume = (size: number) => {
    if (size > remaining) throw new Error("Ukuran GIF melebihi batas ekspor. Kurangi skala atau rentang frame.");
    remaining -= size;
  };
  stream.writeByte = (byte) => { consume(1); writeByte(byte); };
  stream.writeBytes = (data, offset, length = data.length) => {
    consume(length);
    writeBytes(data, offset, length);
  };
  stream.writeBytesView = (data, offset, length = data.byteLength) => {
    consume(length);
    writeBytesView(data, offset, length);
  };

  return ({ rgba, width, height, first, delay, transparent, loop, quality, byteBudget }: GifFrameRequest) => {
    remaining = byteBudget;
    encoder.reset();
    const maxColors = PALETTE_SIZE[quality];
    const { palette, indices } = indexFrame(new Uint8Array(rgba), maxColors, transparent);
    if (first) encoder.writeHeader();
    encoder.writeFrame(indices, width, height, {
      first,
      palette,
      colorDepth: Math.max(2, Math.ceil(Math.log2(palette.length))),
      delay,
      repeat: loop ? 0 : -1,
      transparent,
      transparentIndex: 0,
      dispose: transparent ? 2 : 1,
    });
    // Copy only the written bytes out of the reusable per-frame encode buffer.
    return encoder.bytes().buffer;
  };
}
