/** Hard limits for browser-side animation exports. */
export const MAX_EXPORT_FRAME_COUNT = 1_200;
export const MAX_RENDERED_FRAME_EDGE = 8_192;
export const MAX_RENDERED_FRAME_RGBA_BYTES = 64 * 1024 * 1024;
export const MAX_EXPORT_ARCHIVE_BYTES = 128 * 1024 * 1024;
export const MAX_SPRITESHEET_DIMENSION = 8_192;
export const MAX_SPRITESHEET_PIXEL_COUNT = 32_000_000;

export type MotionFormat = "gif" | "webm";

const MOTION_LIMITS = {
  gif: { edge: 2_048, totalPixels: 180_000_000, maxBytes: 64 * 2 ** 20 },
  webm: { edge: 4_096, totalPixels: 1_000_000_000, maxBytes: 128 * 2 ** 20 },
} as const;

export function validateMotionExport(kind: MotionFormat, width: number, height: number, count: number) {
  validateExportFrameCount(count);
  validateRenderedFrameDimensions(width, height);
  const limit = MOTION_LIMITS[kind];
  if (Math.max(width, height) > limit.edge || width * height * count > limit.totalPixels) {
    throw limitError(`${kind.toUpperCase()} dibatasi ${limit.edge.toLocaleString("id-ID")} px per sisi dan ${(limit.totalPixels / 1e6).toLocaleString("id-ID")} juta piksel total; kurangi skala atau rentang frame`);
  }
  return limit;
}

const BYTES_PER_RGBA_PIXEL = 4;
const ZIP32_MAX_ENTRY_COUNT = 0xfffe;
const ZIP32_MAX_FILENAME_BYTES = 0xffff;
const ZIP32_MAX_UINT32 = 0xfffffffe;
const ZIP32_LOCAL_HEADER_BYTES = 30;
const ZIP32_CENTRAL_HEADER_BYTES = 46;
const ZIP32_END_RECORD_BYTES = 22;

function limitError(detail: string): Error {
  return new Error(`Export melebihi batas: ${detail}.`);
}

function requirePositiveInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${label} harus berupa bilangan bulat positif yang aman.`);
  }
}

function safeProduct(a: number, b: number, label: string): number {
  if (a > Math.floor(Number.MAX_SAFE_INTEGER / b)) {
    throw limitError(`${label} terlalu besar untuk dihitung dengan aman`);
  }
  return a * b;
}

/** Validates the number of rendered frames before starting an export. */
export function validateExportFrameCount(frameCount: number): number {
  requirePositiveInteger(frameCount, "Jumlah frame");
  if (frameCount > MAX_EXPORT_FRAME_COUNT) {
    throw limitError(`jumlah frame maksimal ${MAX_EXPORT_FRAME_COUNT}`);
  }
  return frameCount;
}

/** Validates a single rendered frame before allocating its canvas. */
export function validateRenderedFrameDimensions(width: number, height: number): { width: number; height: number; rgbaBytes: number } {
  requirePositiveInteger(width, "Lebar frame");
  requirePositiveInteger(height, "Tinggi frame");
  if (width > MAX_RENDERED_FRAME_EDGE || height > MAX_RENDERED_FRAME_EDGE) {
    throw limitError(`sisi frame maksimal ${MAX_RENDERED_FRAME_EDGE} piksel`);
  }
  const pixelCount = safeProduct(width, height, "Ukuran frame");
  const rgbaBytes = safeProduct(pixelCount, BYTES_PER_RGBA_PIXEL, "Memori RGBA frame");
  if (rgbaBytes > MAX_RENDERED_FRAME_RGBA_BYTES) {
    throw limitError(`memori RGBA satu frame maksimal ${MAX_RENDERED_FRAME_RGBA_BYTES} byte`);
  }
  return { width, height, rgbaBytes };
}

/** Validates final spritesheet dimensions before allocating its canvas. */
export function validateSpritesheetDimensions(width: number, height: number): { width: number; height: number; pixelCount: number } {
  requirePositiveInteger(width, "Lebar spritesheet");
  requirePositiveInteger(height, "Tinggi spritesheet");
  if (width > MAX_SPRITESHEET_DIMENSION || height > MAX_SPRITESHEET_DIMENSION) {
    throw limitError(`sisi spritesheet maksimal ${MAX_SPRITESHEET_DIMENSION} piksel`);
  }
  const pixelCount = safeProduct(width, height, "Ukuran spritesheet");
  if (pixelCount > MAX_SPRITESHEET_PIXEL_COUNT) {
    throw limitError(`spritesheet maksimal ${MAX_SPRITESHEET_PIXEL_COUNT} piksel`);
  }
  return { width, height, pixelCount };
}

export interface ExportArchiveEntrySize {
  /** UTF-8 filename length, in bytes (not JavaScript string characters). */
  nameByteLength: number;
  /** Uncompressed entry data length in bytes. */
  dataLength: number;
}

/** ZIP32 running totals, excluding the final 22-byte end-of-central-directory record. */
export interface ExportArchiveLayout {
  entryCount: number;
  localSize: number;
  centralSize: number;
}

export function createExportArchiveLayout(): ExportArchiveLayout {
  return { entryCount: 0, localSize: 0, centralSize: 0 };
}

/** Returns total ZIP bytes including local/central headers, filenames, and ZIP32 end record. */
export function validateExportArchiveLayout(layout: ExportArchiveLayout): number {
  if (!Number.isSafeInteger(layout.entryCount) || layout.entryCount < 0 || layout.entryCount > ZIP32_MAX_ENTRY_COUNT) {
    throw limitError("jumlah entri melebihi batas ZIP klasik (65.534)");
  }
  if (!Number.isSafeInteger(layout.localSize) || layout.localSize < 0 || layout.localSize > ZIP32_MAX_UINT32) {
    throw limitError("offset atau ukuran data lokal melebihi batas ZIP klasik");
  }
  if (!Number.isSafeInteger(layout.centralSize) || layout.centralSize < 0 || layout.centralSize > ZIP32_MAX_UINT32) {
    throw limitError("ukuran direktori pusat melebihi batas ZIP klasik");
  }
  const archiveBytes = layout.localSize + layout.centralSize + ZIP32_END_RECORD_BYTES;
  if (archiveBytes > MAX_EXPORT_ARCHIVE_BYTES) {
    throw limitError(`ukuran arsip PNG maksimal ${MAX_EXPORT_ARCHIVE_BYTES} byte termasuk overhead ZIP`);
  }
  return archiveBytes;
}

/** Adds one metadata-only ZIP32 entry and rejects cumulative size before data is retained. */
export function addExportArchiveEntry(
  layout: ExportArchiveLayout,
  entry: ExportArchiveEntrySize,
): ExportArchiveLayout {
  const currentBytes = validateExportArchiveLayout(layout);
  if (layout.entryCount >= ZIP32_MAX_ENTRY_COUNT) {
    throw limitError("jumlah entri melebihi batas ZIP klasik (65.534)");
  }
  if (!Number.isSafeInteger(entry.nameByteLength) || entry.nameByteLength < 0 || entry.nameByteLength > ZIP32_MAX_FILENAME_BYTES) {
    throw limitError("nama file UTF-8 melebihi batas ZIP klasik (65.535 byte)");
  }
  if (!Number.isSafeInteger(entry.dataLength) || entry.dataLength < 0 || entry.dataLength > ZIP32_MAX_UINT32) {
    throw limitError("ukuran data entri melebihi batas ZIP klasik 32-bit");
  }

  const localAddition = ZIP32_LOCAL_HEADER_BYTES + entry.nameByteLength + entry.dataLength;
  const centralAddition = ZIP32_CENTRAL_HEADER_BYTES + entry.nameByteLength;
  const next: ExportArchiveLayout = {
    entryCount: layout.entryCount + 1,
    localSize: layout.localSize + localAddition,
    centralSize: layout.centralSize + centralAddition,
  };
  if (next.localSize > ZIP32_MAX_UINT32) {
    throw limitError("offset atau ukuran data lokal melebihi batas ZIP klasik");
  }
  if (next.centralSize > ZIP32_MAX_UINT32) {
    throw limitError("ukuran direktori pusat melebihi batas ZIP klasik");
  }
  const nextBytes = validateExportArchiveLayout(next);
  if (nextBytes <= currentBytes) {
    throw limitError("ukuran arsip tidak bertambah dengan aman");
  }
  return next;
}
