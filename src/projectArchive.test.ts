import { describe, expect, it } from "vitest";
import { makeZip, type ZipEntry } from "./zip";
import { createProjectArchive, readProjectArchive } from "./projectArchive";

const docFor = (blobKey = "assets/original") => JSON.stringify({
  name: "Karakter",
  width: 320,
  height: 240,
  fps: 24,
  assets: [{ id: "image-1", name: "gambar.png", kind: "blob", blobKey, width: 2, height: 2, mime: "image/png" }],
  bones: [],
  slots: [],
  clips: [],
});

const assetBytes = new Uint8Array([0, 255, 17, 80, 42]);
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
    const archive = await createProjectArchive("Karakter", docFor(), [asset()]);
    const imported = await readProjectArchive(archive);
    expect(imported.name).toBe("Karakter");
    expect(imported.doc).toBe(docFor());
    expect([...new Uint8Array(await imported.assets[0]!.blob.arrayBuffer())]).toEqual([...assetBytes]);
  });

  it("rejects invalid signatures and unsupported versions", async () => {
    await expect(readProjectArchive(new Blob([new Uint8Array(32)]))).rejects.toThrow(/signature ZIP/i);
    await expect(readProjectArchive(rawArchive({ version: 2 }))).rejects.toThrow(/versi.*tidak didukung/i);
  });

  it("rejects missing, extra, duplicate, and unsafe entries", async () => {
    await expect(readProjectArchive(rawArchive({ includeAsset: false }))).rejects.toThrow(/hilang/i);
    await expect(readProjectArchive(rawArchive({ extra: [{ name: "unexpected.bin", data: new Uint8Array([1]) }] }))).rejects.toThrow(/tidak diizinkan/i);
    await expect(readProjectArchive(rawArchive({ duplicate: true }))).rejects.toThrow(/duplikat/i);
    await expect(readProjectArchive(rawArchive({ assetPath: "../outside.bin" }))).rejects.toThrow(/path.*aman/i);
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

  it("rejects unbacked blob assets and blob references on procedural assets", async () => {
    const missingKey = JSON.stringify({ assets: [{ id: "broken", kind: "blob" }], bones: [], slots: [], clips: [] });
    await expect(readProjectArchive(rawArchive({ doc: missingKey }))).rejects.toThrow(/blobKey.*valid/i);
    const proceduralKey = JSON.stringify({ assets: [{ id: "procedural", kind: "procedural", blobKey: "assets/original" }], bones: [], slots: [], clips: [] });
    await expect(readProjectArchive(rawArchive({ doc: proceduralKey }))).rejects.toThrow(/procedural.*tidak boleh memiliki blobKey/i);
  });

  it("rejects conflicting or invalid MIME values across repeated blob references", async () => {
    const conflicting = JSON.stringify({
      assets: [
        { id: "first", kind: "blob", blobKey: "assets/original", mime: "image/jpeg" },
        { id: "second", kind: "blob", blobKey: "assets/original", mime: "image/png" },
      ],
      bones: [], slots: [], clips: [],
    });
    await expect(readProjectArchive(rawArchive({ doc: conflicting }))).rejects.toThrow(/tidak cocok dengan project\.json/i);
    const invalid = JSON.stringify({ assets: [{ id: "bad-mime", kind: "blob", blobKey: "assets/original", mime: "text/plain" }], bones: [], slots: [], clips: [] });
    await expect(readProjectArchive(rawArchive({ doc: invalid }))).rejects.toThrow(/tipe MIME aset blob.*tidak valid/i);
  });

  it("requires archive asset references and manifest rows to match", async () => {
    await expect(readProjectArchive(rawArchive({ doc: docFor("assets/missing") }))).rejects.toThrow(/tidak cocok/i);
    const noAssets = JSON.stringify({ assets: [], bones: [], slots: [], clips: [] });
    await expect(readProjectArchive(rawArchive({ doc: noAssets }))).rejects.toThrow(/ekstra/i);
  });
});
