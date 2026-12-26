import { describe, expect, it } from "vitest";
import { makeZip, type ZipEntry } from "./zip";
import { createProjectArchive, readProjectArchive } from "./projectArchive";
import { blankDoc } from "./model";

const docFor = (blobKey = "assets/original") => {
  const doc = blankDoc(320, 240, 24, "Karakter");
  doc.assets.push({ id: "image-1", name: "gambar.png", kind: "blob", blobKey, width: 2, height: 2, mime: "image/png" });
  return JSON.stringify(doc);
};

const assetBytes = new Uint8Array(24);
assetBytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
assetBytes.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
new DataView(assetBytes.buffer).setUint32(16, 2);
new DataView(assetBytes.buffer).setUint32(20, 2);
const asset = () => ({
  blobKey: "assets/original",
  name: "gambar.png",
  mimeType: "image/png",
  blob: new Blob([assetBytes], { type: "image/png" }),
});

function rawArchive(options: {
  version?: number;
  doc?: string;
  mimeType?: string;
  size?: number;
  assetPath?: string;
  includeAsset?: boolean;
  extra?: ZipEntry[];
  duplicate?: boolean;
} = {}): Blob {
  const path = options.assetPath ?? "assets/000.bin";
  const data = options.includeAsset === false ? undefined : assetBytes;
  const manifest = {
    format: "pivora-animproj",
    version: options.version ?? 1,
    name: "Karakter",
    assets: [{ blobKey: "assets/original", path, name: "gambar.png", mimeType: options.mimeType ?? "image/png", size: options.size ?? assetBytes.length }],
  };
  const entries: ZipEntry[] = [
    { name: "manifest.json", data: new TextEncoder().encode(JSON.stringify(manifest)) },
    { name: "project.json", data: new TextEncoder().encode(options.doc ?? docFor()) },
    ...(data ? [{ name: path, data }] : []),
    ...(options.extra ?? []),
  ];
  if (options.duplicate && data) entries.push({ name: path, data });
  return makeZip(entries);
}

describe("portable project archive", () => {
  it("round-trips document and exact image bytes", async () => {
    const serialized = docFor();
    const archive = await createProjectArchive("Karakter", serialized, [asset()]);
    const imported = await readProjectArchive(archive);
    expect(imported.name).toBe("Karakter");
    expect(imported.doc).toBe(serialized);
    expect([...new Uint8Array(await imported.assets[0]!.blob.arrayBuffer())]).toEqual([...assetBytes]);
  });

  it("round-trips optional explicit rotation modes and preserves legacy omission", async () => {
    const doc = blankDoc(320, 240, 24, "Karakter");
    doc.assets.push({ id: "image-1", name: "gambar.png", kind: "blob", blobKey: "assets/original", width: 2, height: 2, mime: "image/png" });
    const clip = doc.clips[0]!;
    clip.tracks = [{ boneId: doc.bones[0]!.id, keys: [
      { id: "shortest-key", frame: 0, x: 0, y: 0, rotation: 0, interp: "linear", rotationMode: "shortest" },
      { id: "continuous-key", frame: 1, x: 0, y: 0, rotation: 720, interp: "linear", rotationMode: "continuous" },
      { id: "legacy-key", frame: 2, x: 0, y: 0, rotation: 720, interp: "linear" },
    ] }];
    const slot = {
      id: "slot", name: "Slot", boneId: null, visible: true, locked: false, z: 0,
      x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, pivotX: 0.5, pivotY: 0.5,
      attachment: { kind: "sprite" as const, assetId: "image-1" },
    };
    doc.slots.push(slot);
    clip.slotTracks = [{ slotId: slot.id, keys: [
      { id: "slot-shortest-key", frame: 0, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, interp: "linear", rotationMode: "shortest" },
      { id: "slot-continuous-key", frame: 1, x: 0, y: 0, rotation: 720, scaleX: 1, scaleY: 1, opacity: 1, interp: "linear", rotationMode: "continuous" },
      { id: "slot-legacy-key", frame: 2, x: 0, y: 0, rotation: 720, scaleX: 1, scaleY: 1, opacity: 1, interp: "linear" },
    ] }];
    const serialized = JSON.stringify(doc);
    const imported = await readProjectArchive(await createProjectArchive(doc.name, serialized, [asset()]));
    expect(imported.doc).toBe(serialized);
    const restored = JSON.parse(imported.doc);
    expect(restored.clips[0].tracks[0].keys.map((key: { rotationMode?: string }) => key.rotationMode))
      .toEqual(["shortest", "continuous", undefined]);
    expect(restored.clips[0].slotTracks[0].keys.map((key: { rotationMode?: string }) => key.rotationMode))
      .toEqual(["shortest", "continuous", undefined]);
  });

  it("backs up a frame-by-frame project beyond the former 100-image limit", async () => {
    const doc = blankDoc(320, 240, 24, "Cel panjang");
    const template = asset();
    const assets = Array.from({ length: 120 }, (_, index) => ({
      ...template, blobKey: `blob-${index}`,
    }));
    doc.assets = assets.map(({ blobKey }) => ({
      id: blobKey, name: blobKey, blobKey, kind: "blob",
      width: 2, height: 2, mime: "image/png", generatedCel: true,
    }));
    doc.slots.push({
      id: "drawing", name: "Drawing", boneId: null, visible: true, locked: false,
      z: 0, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, pivotX: 0, pivotY: 0,
      attachment: {
        kind: "sequence", loop: false,
        frames: doc.assets.map(({ id }) => ({ id: `frame-${id}`, assetId: id, duration: 1 })),
      },
    });
    doc.clips[0]!.duration = 120;

    const restored = await readProjectArchive(await createProjectArchive(doc.name, JSON.stringify(doc), assets));
    expect(restored.assets).toHaveLength(120);
    expect(JSON.parse(restored.doc).slots[0].attachment).toEqual(doc.slots[0]!.attachment);
  });

  it("exports a legacy document as the current schema", async () => {
    const legacy = JSON.parse(docFor()) as Record<string, unknown>;
    delete legacy.schemaVersion;
    const archive = await createProjectArchive("Karakter", JSON.stringify(legacy), [asset()]);
    const imported = await readProjectArchive(archive);
    expect(JSON.parse(imported.doc).schemaVersion).toBe(1);
  });

  it("rejects invalid signatures and unsupported versions", async () => {
    await expect(readProjectArchive(new Blob([new Uint8Array(32)]))).rejects.toThrow(/signature ZIP/i);
    await expect(readProjectArchive(rawArchive({ version: 2 }))).rejects.toThrow(/versi.*tidak didukung/i);
  });

  it("upgrades a legacy archive document missing schemaVersion", async () => {
    const legacy = JSON.parse(docFor()) as Record<string, unknown>;
    delete legacy.schemaVersion;
    const imported = await readProjectArchive(rawArchive({ doc: JSON.stringify(legacy) }));
    expect(JSON.parse(imported.doc).schemaVersion).toBe(1);
  });

  it("rejects missing, extra, duplicate, and unsafe entries", async () => {
    await expect(readProjectArchive(rawArchive({ includeAsset: false }))).rejects.toThrow(/hilang/i);
    await expect(readProjectArchive(rawArchive({ extra: [{ name: "unexpected.bin", data: new Uint8Array([1]) }] }))).rejects.toThrow(/tidak diizinkan/i);
    await expect(readProjectArchive(rawArchive({ duplicate: true }))).rejects.toThrow(/duplikat/i);
    await expect(readProjectArchive(rawArchive({ assetPath: "../outside.bin" }))).rejects.toThrow(/path.*aman/i);
  });

  it("rejects assets with excessive dimensions before accepting an archive", async () => {
    const oversized = new Uint8Array(assetBytes);
    new DataView(oversized.buffer).setUint32(16, 9000);
    const archive = makeZip([
      { name: "manifest.json", data: new TextEncoder().encode(JSON.stringify({
        format: "pivora-animproj",
        version: 1,
        name: "Karakter",
        assets: [{ blobKey: "assets/original", path: "assets/000.bin", name: "gambar.png", mimeType: "image/png", size: oversized.length }],
      })) },
      { name: "project.json", data: new TextEncoder().encode(docFor()) },
      { name: "assets/000.bin", data: oversized },
    ]);
    await expect(readProjectArchive(archive)).rejects.toThrow(/dimensi gambar.*8192/i);
  });

  it("rejects corrupted entry bytes", async () => {
    const archive = await createProjectArchive("Karakter", docFor(), [asset()]);
    const bytes = new Uint8Array(await archive.arrayBuffer());
    const needle = [...assetBytes];
    let offset = -1;
    for (let i = 0; i <= bytes.length - needle.length; i += 1) {
      if (needle.every((value, index) => bytes[i + index] === value)) { offset = i; break; }
    }
    expect(offset).toBeGreaterThanOrEqual(0);
    bytes[offset + 2] = bytes[offset + 2]! ^ 0xff;
    await expect(readProjectArchive(new Blob([bytes]))).rejects.toThrow(/checksum.*rusak/i);
  });

  it("rejects a local header CRC that differs from the central directory", async () => {
    const bytes = new Uint8Array(await rawArchive().arrayBuffer());
    // The ZIP local-header CRC starts 14 bytes after the first header, for manifest.json.
    bytes[14] = bytes[14]! ^ 0xff;
    await expect(readProjectArchive(new Blob([bytes]))).rejects.toThrow(/header lokal dan direktori pusat ZIP berbeda/i);
  });

  it("rejects empty exported asset names", async () => {
    await expect(createProjectArchive("Karakter", docFor(), [{ ...asset(), name: "  " }])).rejects.toThrow(/nama file gambar kosong/i);
  });

  it("rejects asset metadata size and mime mismatches", async () => {
    await expect(readProjectArchive(rawArchive({ size: assetBytes.length + 1 }))).rejects.toThrow(/ukuran gambar.*tidak cocok/i);
    await expect(readProjectArchive(rawArchive({ mimeType: "image/gif" }))).rejects.toThrow(/tipe gambar tidak valid/i);
  });

  it("rejects malformed project asset rows", async () => {
    const malformed = JSON.stringify({ assets: [null], bones: [], slots: [], clips: [] });
    await expect(readProjectArchive(rawArchive({ doc: malformed }))).rejects.toThrow(/baris assets.*tidak valid/i);
  });

  it("rejects an archived polygon vertex outside its nested source rectangle", async () => {
    const doc = blankDoc(320, 240, 24, "Karakter");
    doc.assets.push(
      { id: "source-art", name: "Sumber", kind: "blob", blobKey: "source-blob", width: 2, height: 2, mime: "image/png" },
      {
        id: "slice-art", name: "Part", kind: "blob", blobKey: "part-blob", width: 2, height: 2, mime: "image/png",
        slice: {
          sourceId: "source-1", kind: "polygon", rect: { x: 0, y: 0, width: 2, height: 2 },
          polygon: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 2.01 }], canvasOffsetX: 0, canvasOffsetY: 0,
        },
      },
    );
    doc.artworkSources = [{ id: "source-1", assetId: "source-art", name: "Sumber", x: 0, y: 0, scale: 1 }];
    const manifest = {
      format: "pivora-animproj", version: 1, name: "Karakter",
      assets: [
        { blobKey: "source-blob", path: "assets/000.bin", name: "source.png", mimeType: "image/png", size: assetBytes.length },
        { blobKey: "part-blob", path: "assets/001.bin", name: "part.png", mimeType: "image/png", size: assetBytes.length },
      ],
    };
    const archive = makeZip([
      { name: "manifest.json", data: new TextEncoder().encode(JSON.stringify(manifest)) },
      { name: "project.json", data: new TextEncoder().encode(JSON.stringify(doc)) },
      { name: "assets/000.bin", data: assetBytes },
      { name: "assets/001.bin", data: assetBytes },
    ]);
    await expect(readProjectArchive(archive)).rejects.toThrow(/assets\[1\]\.slice\.polygon\[2\]\.y.*persegi irisan/i);
  });

  it("rejects unbacked blob assets and blob references on procedural assets", async () => {
    const missingKeyDoc = blankDoc(320, 240, 24, "Karakter");
    missingKeyDoc.assets.push({ id: "broken", name: "broken.png", kind: "blob", width: 2, height: 2, mime: "image/png" } as never);
    await expect(readProjectArchive(rawArchive({ doc: JSON.stringify(missingKeyDoc) }))).rejects.toThrow(/aset blob.*blobKey yang valid/i);
    const proceduralDoc = blankDoc(320, 240, 24, "Karakter");
    proceduralDoc.assets.push({ id: "procedural", name: "generated", kind: "procedural", proceduralId: "part", width: 2, height: 2, blobKey: "assets/original" } as never);
    await expect(readProjectArchive(rawArchive({ doc: JSON.stringify(proceduralDoc) }))).rejects.toThrow(/aset procedural tidak boleh memiliki blobKey/i);
  });

  it("rejects conflicting or invalid MIME values across repeated blob references", async () => {
    const conflictingDoc = blankDoc(320, 240, 24, "Karakter");
    conflictingDoc.assets.push(
      { id: "first", name: "first.jpg", kind: "blob", blobKey: "assets/original", width: 2, height: 2, mime: "image/jpeg" },
      { id: "second", name: "second.png", kind: "blob", blobKey: "assets/original", width: 2, height: 2, mime: "image/png" },
    );
    await expect(readProjectArchive(rawArchive({ doc: JSON.stringify(conflictingDoc) }))).rejects.toThrow(/tidak cocok dengan project\.json/i);
    const invalidDoc = blankDoc(320, 240, 24, "Karakter");
    invalidDoc.assets.push({ id: "bad-mime", name: "bad.png", kind: "blob", blobKey: "assets/original", width: 2, height: 2, mime: "text/plain" } as never);
    await expect(readProjectArchive(rawArchive({ doc: JSON.stringify(invalidDoc) }))).rejects.toThrow(/assets\[0\]\.mime.*tidak didukung/i);
  });

  it("requires archive asset references and manifest rows to match", async () => {
    await expect(readProjectArchive(rawArchive({ doc: docFor("assets/missing") }))).rejects.toThrow(/tidak cocok/i);
    const noAssets = blankDoc(320, 240, 24, "Karakter");
    noAssets.assets = [];
    await expect(readProjectArchive(rawArchive({ doc: JSON.stringify(noAssets) }))).rejects.toThrow(/ekstra/i);
  });
});
