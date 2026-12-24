import { makeZip, type ZipEntry } from "./zip";
import { readImageFileDimensions } from "./imageLimits";
import { parsePcmWav, WAV_MIME } from "./audioMedia";
import { migrateProjectDoc, parseProjectDoc } from "./projectValidation";
import type { ProjectDoc } from "./model";

export const PROJECT_ARCHIVE_LIMITS = {
  maxFileBytes: 52 * 1024 * 1024,
  maxUncompressedBytes: 50 * 1024 * 1024,
  maxProjectBytes: 8 * 1024 * 1024,
  maxManifestBytes: 1024 * 1024,
  maxAssetBytes: 10 * 1024 * 1024,
  maxAssets: 1_000,
} as const;

const FORMAT = "pivora-animproj";
const VERSION = 1;
const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export interface ArchiveAsset {
  blobKey: string;
  name: string;
  mimeType: string;
  blob: Blob;
}

export interface ParsedProjectArchive {
  name: string;
  doc: string;
  assets: Array<{ oldKey: string; name: string; mimeType: string; blob: Blob }>;
}

interface Manifest {
  format: string;
  version: number;
  name: string;
  assets: Array<{ blobKey: string; path: string; name: string; mimeType: string; size: number }>;
}

function invalid(message: string): never {
  throw new Error(`Arsip proyek tidak valid: ${message}`);
}

function decodeUtf8(bytes: Uint8Array, label: string): string {
  try { return decoder.decode(bytes); } catch { return invalid(`${label} bukan UTF-8 yang valid.`); }
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const value of bytes) {
    crc ^= value;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function parseDoc(doc: string, allowMigration = false): ProjectDoc {
  let parsed: unknown;
  try { parsed = JSON.parse(doc); } catch { return invalid("dokumen project.json bukan JSON yang valid."); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) invalid("dokumen project.json harus berupa objek.");
  const record = parsed as Record<string, unknown>;
  for (const field of ["assets", "bones", "slots", "clips"]) {
    if (!Array.isArray(record[field])) invalid(`kolom ${field} pada project.json tidak valid.`);
  }
  const assets = record.assets as Array<Record<string, unknown>>;
  for (const asset of assets) {
    if (!asset || typeof asset !== "object" || Array.isArray(asset)) invalid("baris assets pada project.json tidak valid.");
    if (asset.kind !== "blob" && asset.kind !== "procedural") invalid("jenis aset pada project.json tidak didukung.");
    if (asset.kind === "blob" && (typeof asset.blobKey !== "string" || !asset.blobKey)) invalid("setiap aset blob pada project.json harus memiliki blobKey yang valid.");
    if (asset.kind === "procedural" && asset.blobKey !== undefined) invalid("aset procedural tidak boleh memiliki blobKey.");
  }
  try {
    return allowMigration ? migrateProjectDoc(parsed) : parseProjectDoc(parsed);
  } catch (error) {
    invalid(error instanceof Error ? error.message : "dokumen project.json tidak sesuai skema.");
  }
}

type AssetReference = { kind: "image"; mimes: Set<string> } | { kind: "audio"; durations: Set<number> };

function assetReferences(doc: ProjectDoc): Map<string, AssetReference> {
  const references = new Map<string, AssetReference>();
  for (const item of doc.assets) {
    if (item.kind !== "blob") continue;
    const key = item.blobKey!;
    const ref = references.get(key);
    if (ref?.kind === "audio") invalid("kunci berkas audio dan gambar tidak boleh sama.");
    const mimes = ref?.mimes ?? new Set<string>();
    if (item.mime !== undefined) {
      if (!ALLOWED_MIME.has(item.mime)) invalid("tipe MIME aset blob pada project.json tidak valid.");
      mimes.add(item.mime);
    }
    references.set(key, { kind: "image", mimes });
  }
  for (const item of doc.audioAssets ?? []) {
    const ref = references.get(item.blobKey);
    if (ref?.kind === "image") invalid("kunci berkas audio dan gambar tidak boleh sama.");
    const durations = ref?.durations ?? new Set<number>();
    durations.add(item.duration);
    references.set(item.blobKey, { kind: "audio", durations });
  }
  return references;
}

function validateWavPayload(data: Uint8Array, name: string, durations: ReadonlySet<number>): void {
  try {
    const { duration } = parsePcmWav(data);
    if (durations.size !== 1 || !durations.has(duration)) {
      throw new Error("durasi WAV tidak cocok dengan project.json.");
    }
  } catch (error) {
    invalid(`audio ${name} tidak valid: ${error instanceof Error ? error.message : "header WAV rusak"}`);
  }
}

async function validateImagePayload(blob: Blob, name: string): Promise<void> {
  try {
    await readImageFileDimensions(blob);
  } catch (error) {
    invalid(`dimensi gambar ${name} tidak valid: ${error instanceof Error ? error.message : "header gambar rusak"}`);
  }
}

export async function createProjectArchive(name: string, doc: string, assets: ArchiveAsset[]): Promise<Blob> {
  const parsed = parseDoc(doc, true);
  if (!name.trim()) invalid("nama proyek kosong.");
  if (assets.length > PROJECT_ARCHIVE_LIMITS.maxAssets) invalid(`jumlah aset melebihi batas ${PROJECT_ARCHIVE_LIMITS.maxAssets.toLocaleString("id-ID")}.`);
  const referenced = assetReferences(parsed);
  const byKey = new Map(assets.map((asset) => [asset.blobKey, asset]));
  if (byKey.size !== assets.length || byKey.size !== referenced.size || [...referenced.keys()].some((key) => !byKey.has(key))) {
    invalid("data aset proyek hilang atau memiliki referensi tambahan.");
  }
  const manifest: Manifest = { format: FORMAT, version: VERSION, name, assets: [] };
  const entries: ZipEntry[] = [];
  let total = 0;
  const projectBytes = encoder.encode(JSON.stringify(parsed));
  if (projectBytes.length > PROJECT_ARCHIVE_LIMITS.maxProjectBytes) invalid("project.json melebihi batas 8 MiB.");
  total += projectBytes.length;
  entries.push({ name: "project.json", data: projectBytes });
  for (let index = 0; index < assets.length; index += 1) {
    const asset = assets[index]!;
    const ref = referenced.get(asset.blobKey)!;
    const label = ref.kind === "audio" ? "audio" : "gambar";
    if (!asset.name.trim()) invalid(`nama file ${label} kosong; arsip tidak dapat dibuat.`);
    const supported = ref.kind === "audio" ? asset.mimeType === WAV_MIME
      : ALLOWED_MIME.has(asset.mimeType) && (ref.mimes.size === 0 || ref.mimes.size === 1 && ref.mimes.has(asset.mimeType));
    if (!supported || asset.blob.type && asset.blob.type !== asset.mimeType) invalid(`tipe ${label} ${asset.name} tidak didukung atau tidak cocok.`);
    if (asset.blob.size === 0 || asset.blob.size > PROJECT_ARCHIVE_LIMITS.maxAssetBytes) invalid(`${label} ${asset.name} kosong atau melebihi batas 10 MiB.`);
    total += asset.blob.size;
    if (total > PROJECT_ARCHIVE_LIMITS.maxUncompressedBytes) invalid("ukuran total isi arsip melebihi batas 50 MiB.");
    if (ref.kind === "image") await validateImagePayload(asset.blob, asset.name);
    const data = new Uint8Array(await asset.blob.arrayBuffer());
    if (ref.kind === "audio") validateWavPayload(data, asset.name, ref.durations);
    const path = `assets/${String(index).padStart(3, "0")}.bin`;
    manifest.assets.push({ blobKey: asset.blobKey, path, name: asset.name, mimeType: asset.mimeType, size: asset.blob.size });
    entries.push({ name: path, data });
  }
  const manifestBytes = encoder.encode(JSON.stringify(manifest));
  if (manifestBytes.length > PROJECT_ARCHIVE_LIMITS.maxManifestBytes) invalid("manifest melebihi batas 1 MiB.");
  total += manifestBytes.length;
  if (total > PROJECT_ARCHIVE_LIMITS.maxUncompressedBytes) invalid("ukuran total isi arsip melebihi batas 50 MiB.");
  entries.unshift({ name: "manifest.json", data: manifestBytes });
  const archive = makeZip(entries);
  if (archive.size > PROJECT_ARCHIVE_LIMITS.maxFileBytes) invalid("ukuran file arsip melebihi batas impor 52 MiB.");
  return new Blob([archive], { type: "application/x-animproj" });
}

interface ZipEntryInfo { name: string; size: number; crc: number; offset: number; }

function parseZip(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minEnd = Math.max(0, bytes.length - 22 - 65535);
  let endOffset = -1;
  for (let i = bytes.length - 22; i >= minEnd; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { endOffset = i; break; }
  }
  if (endOffset < 0) invalid("signature ZIP tidak ditemukan atau file terpotong.");
  const disk = view.getUint16(endOffset + 4, true);
  const centralDisk = view.getUint16(endOffset + 6, true);
  const diskCount = view.getUint16(endOffset + 8, true);
  const count = view.getUint16(endOffset + 10, true);
  const centralSize = view.getUint32(endOffset + 12, true);
  const centralOffset = view.getUint32(endOffset + 16, true);
  const commentLength = view.getUint16(endOffset + 20, true);
  if (disk || centralDisk || diskCount !== count || count < 2 || count > PROJECT_ARCHIVE_LIMITS.maxAssets + 2 || endOffset + 22 + commentLength !== bytes.length || centralOffset + centralSize !== endOffset) invalid("struktur ZIP multi-disk, komentar, ZIP64, atau direktori pusat tidak didukung.");
  const entries: ZipEntryInfo[] = [];
  const names = new Set<string>();
  let cursor = centralOffset;
  let total = 0;
  for (let i = 0; i < count; i += 1) {
    if (cursor + 46 > endOffset || view.getUint32(cursor, true) !== 0x02014b50) invalid("direktori pusat ZIP rusak.");
    const madeBy = view.getUint16(cursor + 4, true);
    const needed = view.getUint16(cursor + 6, true);
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const modifiedTime = view.getUint16(cursor + 12, true);
    const modifiedDate = view.getUint16(cursor + 14, true);
    const crc = view.getUint32(cursor + 16, true);
    const compressed = view.getUint32(cursor + 20, true);
    const size = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const entryComment = view.getUint16(cursor + 32, true);
    const startDisk = view.getUint16(cursor + 34, true);
    const externalAttributes = view.getUint32(cursor + 38, true);
    const offset = view.getUint32(cursor + 42, true);
    const end = cursor + 46 + nameLength + extraLength + entryComment;
    if (end > endOffset || madeBy !== 20 || needed !== 20 || flags !== 0x0800 || method !== 0 || modifiedTime !== 0 || modifiedDate !== 0x21 || compressed !== size || startDisk !== 0 || extraLength !== 0 || entryComment !== 0 || externalAttributes !== 0) invalid("entri ZIP harus menggunakan format store-only Pivora tanpa metadata tambahan.");
    const name = decodeUtf8(bytes.subarray(cursor + 46, cursor + 46 + nameLength), "Nama entri ZIP");
    if (names.has(name)) invalid(`entri duplikat: ${name}.`);
    names.add(name);
    if (!name || name.startsWith("/") || name.includes("\\") || name.split("/").some((part) => !part || part === "." || part === "..") || name.endsWith("/")) invalid("nama/path entri tidak aman.");
    if (name === "project.json" && size > PROJECT_ARCHIVE_LIMITS.maxProjectBytes) invalid("project.json melebihi batas 8 MiB.");
    if (name === "manifest.json" && size > PROJECT_ARCHIVE_LIMITS.maxManifestBytes) invalid("manifest melebihi batas 1 MiB.");
    if (name.startsWith("assets/") && size > PROJECT_ARCHIVE_LIMITS.maxAssetBytes) invalid(`gambar ${name} melebihi batas 10 MiB.`);
    total += size;
    if (total > PROJECT_ARCHIVE_LIMITS.maxUncompressedBytes) invalid("ukuran total isi arsip melebihi batas 50 MiB.");
    entries.push({ name, size, crc, offset });
    cursor = end;
  }
  if (cursor !== endOffset) invalid("direktori pusat ZIP memiliki data yang tidak diharapkan.");
  const result = new Map<string, Uint8Array>();
  let expectedOffset = 0;
  for (const entry of entries) {
    const offset = entry.offset;
    if (offset !== expectedOffset || offset + 30 > centralOffset || view.getUint32(offset, true) !== 0x04034b50) invalid("header lokal ZIP tidak konsisten.");
    const needed = view.getUint16(offset + 4, true);
    const flags = view.getUint16(offset + 6, true);
    const method = view.getUint16(offset + 8, true);
    const modifiedTime = view.getUint16(offset + 10, true);
    const modifiedDate = view.getUint16(offset + 12, true);
    const crc = view.getUint32(offset + 14, true);
    const compressed = view.getUint32(offset + 18, true);
    const size = view.getUint32(offset + 22, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const name = decodeUtf8(bytes.subarray(offset + 30, offset + 30 + nameLength), "Nama header ZIP");
    const dataOffset = offset + 30 + nameLength + extraLength;
    const dataEnd = dataOffset + size;
    if (needed !== 20 || flags !== 0x0800 || method !== 0 || modifiedTime !== 0 || modifiedDate !== 0x21 || extraLength !== 0 || offset + 30 + nameLength > centralOffset || name !== entry.name || crc !== entry.crc || compressed !== entry.size || size !== entry.size || dataEnd > centralOffset) invalid("header lokal dan direktori pusat ZIP berbeda.");
    const data = bytes.subarray(dataOffset, dataEnd);
    if (crc32(data) !== entry.crc) invalid(`checksum entri ${name} rusak.`);
    result.set(name, data);
    expectedOffset = dataEnd;
  }
  if (expectedOffset !== centralOffset) invalid("terdapat data tersembunyi sebelum direktori pusat.");
  return result;
}

export async function readProjectArchive(file: Blob): Promise<ParsedProjectArchive> {
  if (file.size > PROJECT_ARCHIVE_LIMITS.maxFileBytes) invalid("file melebihi batas 52 MiB.");
  if (file.size < 22) invalid("file terlalu kecil untuk menjadi ZIP.");
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { invalid("arsip tidak dapat dibaca."); }
  const files = parseZip(bytes!);
  const manifestBytes = files.get("manifest.json");
  const projectBytes = files.get("project.json");
  if (!manifestBytes || !projectBytes) invalid("manifest.json atau project.json tidak ditemukan.");
  let manifest: unknown;
  try { manifest = JSON.parse(decodeUtf8(manifestBytes!, "manifest.json")); } catch { invalid("manifest.json bukan JSON UTF-8/JSON yang valid."); }
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) invalid("manifest.json tidak valid.");
  if (!hasExactKeys(manifest as Record<string, unknown>, ["format", "version", "name", "assets"])) invalid("kolom manifest tidak dikenal atau hilang.");
  const m = manifest as Partial<Manifest>;
  if (m.format !== FORMAT || m.version !== VERSION) invalid("format atau versi arsip tidak didukung.");
  if (typeof m.name !== "string" || !m.name.trim() || !Array.isArray(m.assets)) invalid("metadata proyek pada manifest tidak valid.");
  if (m.assets.length > PROJECT_ARCHIVE_LIMITS.maxAssets) invalid(`jumlah aset melebihi batas ${PROJECT_ARCHIVE_LIMITS.maxAssets.toLocaleString("id-ID")}.`);
  const doc = decodeUtf8(projectBytes!, "project.json");
  const parsedDoc = parseDoc(doc, true);
  const referenced = assetReferences(parsedDoc);
  const actualPaths = new Set([...files.keys()].filter((path) => path.startsWith("assets/")));
  const seenKeys = new Set<string>();
  const seenPaths = new Set<string>();
  const assetBytes: Array<{ oldKey: string; name: string; mimeType: string; data: Uint8Array }> = [];
  for (let i = 0; i < m.assets.length; i += 1) {
    const meta = m.assets[i];
    if (!meta || typeof meta !== "object") invalid("metadata gambar tidak valid.");
    const a = meta as Manifest["assets"][number];
    if (!hasExactKeys(meta as Record<string, unknown>, ["blobKey", "path", "name", "mimeType", "size"])) invalid("metadata gambar memiliki kolom tidak dikenal atau hilang.");
    const expectedPath = `assets/${String(i).padStart(3, "0")}.bin`;
    const ref = referenced.get(a.blobKey);
    const label = ref?.kind === "audio" ? "audio" : "gambar";
    const supported = ref?.kind === "audio" ? a.mimeType === WAV_MIME : ALLOWED_MIME.has(a.mimeType);
    if (a.path !== expectedPath || typeof a.blobKey !== "string" || !a.blobKey || typeof a.name !== "string" || !a.name || !supported || !Number.isSafeInteger(a.size) || a.size <= 0 || a.size > PROJECT_ARCHIVE_LIMITS.maxAssetBytes) invalid(`metadata atau tipe ${label} tidak valid.`);
    if (ref?.kind === "image" && ref.mimes.size && (ref.mimes.size !== 1 || !ref.mimes.has(a.mimeType))) invalid(`tipe gambar ${a.name} tidak cocok dengan project.json.`);
    if (seenKeys.has(a.blobKey) || seenPaths.has(a.path)) invalid(`metadata ${label} duplikat.`);
    seenKeys.add(a.blobKey); seenPaths.add(a.path);
    const data = files.get(a.path);
    if (!data) invalid(`file ${label} ${a.path} hilang.`);
    if (data.byteLength !== a.size) invalid(`ukuran ${label} ${a.path} tidak cocok dengan manifest.`);
    if (ref?.kind === "audio") validateWavPayload(data, a.name, ref.durations);
    assetBytes.push({ oldKey: a.blobKey, name: a.name, mimeType: a.mimeType, data });
  }
  if (seenKeys.size !== referenced.size || [...referenced.keys()].some((key) => !seenKeys.has(key))) invalid("referensi aset pada dokumen tidak cocok dengan manifest (aset hilang atau ekstra).");
  if (actualPaths.size !== seenPaths.size || [...actualPaths].some((path) => !seenPaths.has(path))) invalid("arsip memuat file gambar ekstra atau tidak terduga.");
  if (files.size !== seenPaths.size + 2 || [...files.keys()].some((path) => path !== "manifest.json" && path !== "project.json" && !seenPaths.has(path))) invalid("arsip memuat entri yang tidak diizinkan.");
  const assets = assetBytes.map((asset) => ({
    oldKey: asset.oldKey,
    name: asset.name,
    mimeType: asset.mimeType,
    blob: new Blob([asset.data as unknown as BlobPart], { type: asset.mimeType }),
  }));
  for (const asset of assets) {
    if (asset.mimeType !== WAV_MIME) await validateImagePayload(asset.blob, asset.name);
  }
  return { name: m.name, doc: JSON.stringify(parsedDoc), assets };
}
