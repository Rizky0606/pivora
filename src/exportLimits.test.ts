import { describe, expect, it } from "vitest";
import {
  MAX_EXPORT_ARCHIVE_BYTES,
  MAX_EXPORT_FRAME_COUNT,
  MAX_RENDERED_FRAME_EDGE,
  MAX_RENDERED_FRAME_RGBA_BYTES,
  MAX_SPRITESHEET_DIMENSION,
  MAX_SPRITESHEET_PIXEL_COUNT,
  addExportArchiveEntry,
  createExportArchiveLayout,
  validateExportArchiveLayout,
  validateExportFrameCount,
  validateMotionExport,
  validateRenderedFrameDimensions,
  validateSpritesheetDimensions,
} from "./exportLimits";

describe("export preflight limits", () => {
  it("accepts frame-count boundaries and rejects invalid or excessive counts", () => {
    expect(validateExportFrameCount(1)).toBe(1);
    expect(validateExportFrameCount(MAX_EXPORT_FRAME_COUNT)).toBe(MAX_EXPORT_FRAME_COUNT);
    for (const count of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, Infinity, NaN]) {
      expect(() => validateExportFrameCount(count)).toThrow(/jumlah frame/i);
    }
    expect(() => validateExportFrameCount(MAX_EXPORT_FRAME_COUNT + 1)).toThrow(/jumlah frame/i);
  });

  it("bounds one rendered frame by both edge and RGBA allocation size", () => {
    expect(validateRenderedFrameDimensions(4_096, 4_096).rgbaBytes).toBe(MAX_RENDERED_FRAME_RGBA_BYTES);
    expect(validateRenderedFrameDimensions(MAX_RENDERED_FRAME_EDGE, 2_048).rgbaBytes).toBe(MAX_RENDERED_FRAME_RGBA_BYTES);
    expect(() => validateRenderedFrameDimensions(4_097, 4_096)).toThrow(/RGBA satu frame/i);
    expect(() => validateRenderedFrameDimensions(MAX_RENDERED_FRAME_EDGE + 1, 1)).toThrow(/sisi frame/i);
    for (const [width, height] of [[0, 1], [1, -1], [1.1, 1], [Number.MAX_SAFE_INTEGER + 1, 1]] as const) {
      expect(() => validateRenderedFrameDimensions(width, height)).toThrow(/frame/i);
    }
  });

  it("rejects oversized animation exports without reducing scale or frame count", () => {
    expect(validateMotionExport("gif", 2048, 1, 1200).maxBytes).toBe(64 * 2 ** 20);
    expect(() => validateMotionExport("gif", 2049, 1, 1)).toThrow(/GIF/);
    expect(() => validateMotionExport("gif", 2000, 2000, 46)).toThrow(/180 juta/);
    expect(validateMotionExport("webm", 4000, 4000, 62).maxBytes).toBe(128 * 2 ** 20);
    expect(() => validateMotionExport("webm", 4000, 4000, 63)).toThrow(/1\.000 juta/);
    expect(() => validateMotionExport("webm", 4097, 1, 1)).toThrow(/WEBM/);
  });

  it("bounds final spritesheet dimensions and total pixels", () => {
    expect(validateSpritesheetDimensions(4_000, 8_000).pixelCount).toBe(MAX_SPRITESHEET_PIXEL_COUNT);
    expect(() => validateSpritesheetDimensions(4_001, 8_000)).toThrow(/piksel/i);
    expect(() => validateSpritesheetDimensions(MAX_SPRITESHEET_DIMENSION + 1, 1)).toThrow(/sisi spritesheet/i);
    for (const [width, height] of [[0, 1], [1, -1], [1.5, 1], [1, Number.POSITIVE_INFINITY]] as const) {
      expect(() => validateSpritesheetDimensions(width, height)).toThrow(/spritesheet/i);
    }
  });
});

describe("PNG sequence archive preflight", () => {
  it("includes ZIP32 local, central, filename, and end-record overhead in cumulative bytes", () => {
    const dataLength = MAX_EXPORT_ARCHIVE_BYTES - 22 - 30 - 46;
    let layout = addExportArchiveEntry(createExportArchiveLayout(), { nameByteLength: 0, dataLength });
    expect(validateExportArchiveLayout(layout)).toBe(MAX_EXPORT_ARCHIVE_BYTES);
    expect(() => addExportArchiveEntry(layout, { nameByteLength: 0, dataLength: 0 })).toThrow(/ukuran arsip PNG/i);

    layout = addExportArchiveEntry(createExportArchiveLayout(), { nameByteLength: 7, dataLength: 12 });
    expect(validateExportArchiveLayout(layout)).toBe(22 + 30 + 46 + 14 + 12);
    layout = addExportArchiveEntry(layout, { nameByteLength: 5, dataLength: 3 });
    expect(validateExportArchiveLayout(layout)).toBe(22 + 30 + 46 + 14 + 12 + 30 + 46 + 10 + 3);
  });

  it("rejects unsafe sizes, malformed ZIP layouts, and excessive entry counts", () => {
    const empty = createExportArchiveLayout();
    for (const dataLength of [-1, 1.25, Number.MAX_SAFE_INTEGER + 1, Infinity]) {
      expect(() => addExportArchiveEntry(empty, { nameByteLength: 0, dataLength })).toThrow(/ukuran data entri/i);
    }
    expect(() => addExportArchiveEntry(empty, { nameByteLength: 65_536, dataLength: 0 })).toThrow(/nama file UTF-8/i);
    expect(() => validateExportArchiveLayout({ entryCount: 0, localSize: Number.MAX_SAFE_INTEGER + 1, centralSize: 0 })).toThrow(/lokal/i);

    let layout = empty;
    for (let index = 0; index < 0xfffe; index += 1) {
      layout = addExportArchiveEntry(layout, { nameByteLength: 0, dataLength: 0 });
    }
    expect(layout.entryCount).toBe(0xfffe);
    expect(() => addExportArchiveEntry(layout, { nameByteLength: 0, dataLength: 0 })).toThrow(/jumlah entri/i);
  });
});
