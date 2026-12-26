export const MAX_IMAGE_EDGE = 8192;
export const MAX_IMAGE_PIXELS = 32_000_000;
const HEADER_BYTES = 256 * 1024;

export interface ImageDimensions {
  width: number;
  height: number;
}

export function validateImageDimensions({ width, height }: ImageDimensions): ImageDimensions {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new Error("Dimensi gambar tidak valid.");
  }
  if (width > MAX_IMAGE_EDGE || height > MAX_IMAGE_EDGE || width * height > MAX_IMAGE_PIXELS) {
    throw new Error(
      `Dimensi gambar melewati batas ${MAX_IMAGE_EDGE}×${MAX_IMAGE_EDGE} piksel dan ${MAX_IMAGE_PIXELS.toLocaleString("id-ID")} piksel total. Kecilkan gambar sebelum impor.`,
    );
  }
  return { width, height };
}

function ascii(bytes: Uint8Array, offset: number, value: string): boolean {
  return [...value].every((character, index) => bytes[offset + index] === character.charCodeAt(0));
}

function dimensionsFromHeader(bytes: Uint8Array): ImageDimensions | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 && ascii(bytes, 1, "PNG\r\n\x1a\n") && ascii(bytes, 12, "IHDR")
  ) {
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (bytes.length >= 30 && ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP")) {
    const chunk = String.fromCharCode(...bytes.subarray(12, 16));
    if (chunk === "VP8X") {
      return {
        width: 1 + bytes[24]! + (bytes[25]! << 8) + (bytes[26]! << 16),
        height: 1 + bytes[27]! + (bytes[28]! << 8) + (bytes[29]! << 16),
      };
    }
    if (chunk === "VP8 " && bytes.length >= 30 && ascii(bytes, 23, "\x9d\x01\x2a")) {
      return {
        width: view.getUint16(26, true) & 0x3fff,
        height: view.getUint16(28, true) & 0x3fff,
      };
    }
    if (chunk === "VP8L" && bytes.length >= 25 && bytes[20] === 0x2f) {
      return {
        width: 1 + bytes[21]! + ((bytes[22]! & 0x3f) << 8),
        height: 1 + (bytes[22]! >> 6) + (bytes[23]! << 2) + ((bytes[24]! & 0x0f) << 10),
      };
    }
    return null;
  }
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;

  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset++];
    if (marker === undefined || marker === 0xd9 || marker === 0xda) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) return null;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.length) return null;
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (length < 7) return null;
      return { height: view.getUint16(offset + 3), width: view.getUint16(offset + 5) };
    }
    offset += length;
  }
  return null;
}

/** Reads dimensions from the encoded header, before an image decoder allocates its pixel buffer. */
export async function readImageFileDimensions(file: Blob): Promise<ImageDimensions> {
  const header = new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer());
  const dimensions = dimensionsFromHeader(header);
  if (!dimensions) {
    throw new Error("Header gambar tidak valid atau dimensinya tidak dapat dibaca sebelum decode.");
  }
  return validateImageDimensions(dimensions);
}
async function decodeImageSource(src: string, decodeError: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = src;
  try {
    await image.decode();
  } catch {
    throw new Error(decodeError);
  }
  validateImageDimensions({ width: image.naturalWidth, height: image.naturalHeight });
  return image;
}

/** Checks an object URL's encoded dimensions before decoding its stored image. */
export async function decodeImageUrl(url: string, decodeError: string): Promise<HTMLImageElement> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(decodeError);
  await readImageFileDimensions(await response.blob());
  return decodeImageSource(url, decodeError);
}

/** Decodes a Blob only after its encoded dimensions pass the allocation limits. */
export async function decodeImageBlob(file: Blob, decodeError: string): Promise<HTMLImageElement> {
  await readImageFileDimensions(file);
  const url = URL.createObjectURL(file);
  try {
    return await decodeImageSource(url, decodeError);
  } finally {
    URL.revokeObjectURL(url);
  }
}
