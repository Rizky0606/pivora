import { describe, expect, it, vi } from "vitest";
import {
  MAX_IMAGE_EDGE,
  MAX_IMAGE_PIXELS,
  decodeImageBlob,
  decodeImageUrl,
  readImageFileDimensions,
  validateImageDimensions,
} from "./imageLimits";

function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  bytes.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}

describe("image dimension limits", () => {
  it("accepts dimensions at the configured edge and pixel limits", () => {
    expect(validateImageDimensions({ width: MAX_IMAGE_EDGE, height: 1 })).toEqual({
      width: MAX_IMAGE_EDGE,
      height: 1,
    });
    expect(validateImageDimensions({ width: 4_000, height: MAX_IMAGE_PIXELS / 4_000 })).toEqual({
      width: 4_000,
      height: MAX_IMAGE_PIXELS / 4_000,
    });
    expect(() => validateImageDimensions({ width: 4_001, height: 8_000 })).toThrow(/32/);
    expect(() => validateImageDimensions({ width: MAX_IMAGE_EDGE + 1, height: 1 })).toThrow(/8192/);
  });

  it("rejects oversized dimensions from the encoded PNG header without decoding", async () => {
    await expect(readImageFileDimensions(new Blob([pngHeader(8193, 1).buffer as ArrayBuffer]))).rejects.toThrow(/8192/);
    await expect(readImageFileDimensions(new Blob([pngHeader(8000, 5000).buffer as ArrayBuffer]))).rejects.toThrow(/32/);
  });

  it("rejects oversized encoded dimensions before creating a decoder", async () => {
    const createObjectURL = vi.spyOn(URL, "createObjectURL");
    const image = { decode: vi.fn(), naturalWidth: 1, naturalHeight: 1 };
    vi.stubGlobal("Image", vi.fn(() => image));
    try {
      await expect(decodeImageBlob(new Blob([pngHeader(8193, 1).buffer as ArrayBuffer]), "decode failed")).rejects.toThrow(/8192/);
      await expect(decodeImageBlob(new Blob([pngHeader(8000, 5000).buffer as ArrayBuffer]), "decode failed")).rejects.toThrow(/32/);
      expect(createObjectURL).not.toHaveBeenCalled();
      expect(image.decode).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      createObjectURL.mockRestore();
    }
  });

  it("checks stored image headers before constructing a decoder", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Blob([pngHeader(8193, 1).buffer as ArrayBuffer])));
    const image = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("Image", image);
    try {
      await expect(decodeImageUrl("blob:stored-image", "decode failed")).rejects.toThrow(/8192/);
      expect(fetchMock).toHaveBeenCalledWith("blob:stored-image");
      expect(image).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("validates decoded dimensions too and revokes its temporary URL", async () => {
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test-image");
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL");
    const image = { decode: vi.fn().mockResolvedValue(undefined), naturalWidth: 8193, naturalHeight: 1 };
    vi.stubGlobal("Image", class {
      decode = image.decode;
      naturalWidth = image.naturalWidth;
      naturalHeight = image.naturalHeight;
    });
    try {
      await expect(decodeImageBlob(new Blob([pngHeader(1, 1).buffer as ArrayBuffer]), "decode failed")).rejects.toThrow(/8192/);
      expect(createObjectURL).toHaveBeenCalledOnce();
      expect(image.decode).toHaveBeenCalledOnce();
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:test-image");
    } finally {
      vi.unstubAllGlobals();
      createObjectURL.mockRestore();
      revokeObjectURL.mockRestore();
    }
  });

  it("rejects malformed dimensions and unreadable headers", async () => {
    expect(() => validateImageDimensions({ width: 0, height: 10 })).toThrow(/tidak valid/i);
    await expect(readImageFileDimensions(new Blob([new Uint8Array(24)]))).rejects.toThrow(/header/i);
  });
});
