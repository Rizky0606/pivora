// Minimal ZIP writer (store method, no compression).

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    crc = (CRC_TABLE[(crc ^ (data[i] as number)) & 0xff] as number) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const ZIP32_MAX_ENTRY_COUNT = 0xfffe;
const ZIP32_MAX_FILENAME_LENGTH = 0xffff;
const ZIP32_MAX_UINT32 = 0xfffffffe;

export interface ZipEntrySize {
  nameByteLength: number;
  dataLength: number;
}

export interface Zip32Layout {
  entryCount: number;
  localSize: number;
  centralSize: number;
}

function zip32LimitError(detail: string): Error {
  return new Error(`Arsip melebihi batas ZIP klasik (ZIP64 tidak didukung): ${detail}.`);
}

export function addZip32Entry(layout: Zip32Layout, entry: ZipEntrySize): Zip32Layout {
  if (layout.entryCount >= ZIP32_MAX_ENTRY_COUNT) {
    throw zip32LimitError("jumlah entri melebihi 65.534");
  }
  if (!Number.isSafeInteger(entry.nameByteLength) || entry.nameByteLength < 0 || entry.nameByteLength > ZIP32_MAX_FILENAME_LENGTH) {
    throw zip32LimitError("nama file UTF-8 melebihi 65.535 byte");
  }
  if (!Number.isSafeInteger(entry.dataLength) || entry.dataLength < 0 || entry.dataLength > ZIP32_MAX_UINT32) {
    throw zip32LimitError("ukuran data entri melebihi batas 32-bit");
  }

  const localSize = layout.localSize + 30 + entry.nameByteLength + entry.dataLength;
  const centralSize = layout.centralSize + 46 + entry.nameByteLength;
  if (localSize > ZIP32_MAX_UINT32) {
    throw zip32LimitError("offset atau ukuran data lokal melebihi batas 32-bit");
  }
  if (centralSize > ZIP32_MAX_UINT32) {
    throw zip32LimitError("ukuran direktori pusat melebihi batas 32-bit");
  }

  return { entryCount: layout.entryCount + 1, localSize, centralSize };
}

export function validateZip32Layout(entries: readonly ZipEntrySize[]): Zip32Layout {
  if (entries.length > ZIP32_MAX_ENTRY_COUNT) {
    throw zip32LimitError("jumlah entri melebihi 65.534");
  }
  let layout: Zip32Layout = { entryCount: 0, localSize: 0, centralSize: 0 };
  for (const entry of entries) layout = addZip32Entry(layout, entry);
  return layout;
}

export function makeZip(entries: ZipEntry[]): Blob {
  if (entries.length > ZIP32_MAX_ENTRY_COUNT) {
    throw zip32LimitError("jumlah entri melebihi 65.534");
  }
  const encoder = new TextEncoder();
  const names: Uint8Array[] = [];
  let layout: Zip32Layout = { entryCount: 0, localSize: 0, centralSize: 0 };
  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    layout = addZip32Entry(layout, { nameByteLength: nameBytes.length, dataLength: entry.data.length });
    names.push(nameBytes);
  }

  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index] as ZipEntry;
    const nameBytes = names[index] as Uint8Array;
    const crc = crc32(entry.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 filename flag
    local.setUint16(8, 0, true); // store
    local.setUint16(10, 0, true);
    local.setUint16(12, 0x21, true); // 1980-01-01
    local.setUint32(14, crc, true);
    local.setUint32(18, entry.data.length, true);
    local.setUint32(22, entry.data.length, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, entry.data);

    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint16(12, 0, true);
    cen.setUint16(14, 0x21, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, entry.data.length, true);
    cen.setUint32(24, entry.data.length, true);
    cen.setUint16(28, nameBytes.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);

    offset += 30 + nameBytes.length + entry.data.length;
  }

  const centralSize = layout.centralSize;
  offset = layout.localSize;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);

  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)] as BlobPart[], {
    type: "application/zip",
  });
}
