import { describe, expect, it } from "vitest";
import {
  addZip32Entry,
  makeZip,
  validateZip32Layout,
  type Zip32Layout,
  type ZipEntrySize,
} from "./zip";

const MAX_ENTRY_COUNT = 0xfffe;
const MAX_UINT16 = 0xffff;
const MAX_UINT32 = 0xffffffff;
const MAX_SAFE_UINT32 = MAX_UINT32 - 1;
const emptyLayout = (): Zip32Layout => ({ entryCount: 0, localSize: 0, centralSize: 0 });
const metadata = (nameByteLength: number, dataLength: number): ZipEntrySize => ({
  nameByteLength,
  dataLength,
});

describe("classic ZIP size validation", () => {
  it("accepts ZIP32 field boundaries and rejects overflow without allocating entry data", () => {
    let layout = emptyLayout();
    for (let i = 0; i < MAX_ENTRY_COUNT; i += 1) layout = addZip32Entry(layout, metadata(0, 0));
    expect(layout.entryCount).toBe(MAX_ENTRY_COUNT);
    expect(() => addZip32Entry(layout, metadata(0, 0))).toThrow(/jumlah entri/i);
    expect(() => validateZip32Layout(new Array(MAX_ENTRY_COUNT + 1))).toThrow(/jumlah entri/i);
    expect(() => makeZip(new Array(MAX_ENTRY_COUNT + 1))).toThrow(/jumlah entri/i);

    expect(validateZip32Layout([metadata(MAX_UINT16, 0)]).entryCount).toBe(1);
    expect(() => validateZip32Layout([metadata(MAX_UINT16 + 1, 0)])).toThrow(/nama file UTF-8/i);

    const maxLocalDataLength = MAX_SAFE_UINT32 - 30;
    expect(validateZip32Layout([metadata(0, maxLocalDataLength)]).localSize).toBe(MAX_SAFE_UINT32);
    expect(() => validateZip32Layout([metadata(0, maxLocalDataLength + 1)])).toThrow(/lokal/i);
    expect(() => validateZip32Layout([metadata(0, MAX_UINT32 - 30)])).toThrow(/lokal/i);
    expect(() => validateZip32Layout([metadata(0, MAX_UINT32)])).toThrow(/ukuran data entri/i);
    expect(() => validateZip32Layout([metadata(0, MAX_UINT32 + 1)])).toThrow(/ukuran data entri/i);

    let nearFullCentral = emptyLayout();
    for (let i = 0; i < MAX_ENTRY_COUNT - 1; i += 1) {
      nearFullCentral = addZip32Entry(nearFullCentral, metadata(65_492, 0));
    }
    const maxCentral = addZip32Entry(nearFullCentral, metadata(65_494, 0));
    expect(maxCentral.entryCount).toBe(MAX_ENTRY_COUNT);
    expect(maxCentral.centralSize).toBe(MAX_SAFE_UINT32);
    expect(() => addZip32Entry(nearFullCentral, metadata(65_495, 0))).toThrow(/direktori pusat/i);
  });

  it("builds a small valid store archive", async () => {
    const blob = makeZip([{ name: "café.txt", data: new Uint8Array([1, 2, 3]) }]);
    expect(blob.type).toBe("application/zip");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(26, true)).toBe(new TextEncoder().encode("café.txt").length);
    expect(bytes.slice(30, 33)).toEqual(new Uint8Array([0x63, 0x61, 0x66]));
    expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
    expect(view.getUint16(bytes.length - 14, true)).toBe(1);
  });
});
