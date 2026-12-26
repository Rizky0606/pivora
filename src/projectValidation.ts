import {
  MAX_EXPOSURE_OFFSET,
  MAX_IK_COORD,
  MAX_MESH_INFLUENCES,
  MAX_MESH_TRIANGLES,
  MAX_MESH_VERTICES,
  MESH_COORD_LIMIT,
  type ProjectDoc,
} from "./model";

const MAX_CANVAS_EDGE = 8_192;
const MAX_CANVAS_PIXELS = 16_777_216;
const MAX_CLIP_DURATION = 960;
const MAX_EXPOSURE_DURATION = 480;
const MAX_FPS = 240;
const MAX_ASSET_EDGE = 8_192;
const MAX_ASSET_PIXELS = 32_000_000;
const INTERPOLATIONS: Record<string, true> = { linear: true, easeInOut: true, smooth: true, step: true };
const ROTATION_MODES: Record<string, true> = { shortest: true, continuous: true };
const PART_ROLES: Record<string, true> = {
  kepala: true, badan: true, lenganAtasKanan: true, lenganBawahKanan: true, tanganKanan: true, tanganKepalanKanan: true,
  lenganAtasKiri: true, lenganBawahKiri: true, tanganKiri: true, tanganKepalanKiri: true, kakiKanan: true, kakiKiri: true, wajah: true,
  lenganAtasDekat: true, lenganBawahDekat: true, tanganDekat: true, tanganKepalanDekat: true, lenganAtasJauh: true,
  lenganBawahJauh: true, tanganJauh: true, tanganKepalanJauh: true, pahaDekat: true, betisDekat: true, kakiDekat: true,
  pahaJauh: true, betisJauh: true, kakiJauh: true, lainnya: true,
};
const BONE_ROLES: Record<string, true> = {
  root: true, pinggul: true, dada: true, kepala: true, lenganAtasKanan: true, lenganBawahKanan: true, tanganKanan: true,
  lenganAtasKiri: true, lenganBawahKiri: true, tanganKiri: true, kakiKanan: true, kakiKiri: true, lenganAtasDekat: true,
  lenganBawahDekat: true, tanganDekat: true, lenganAtasJauh: true, lenganBawahJauh: true, tanganJauh: true, pahaDekat: true,
  betisDekat: true, kakiDekat: true, pahaJauh: true, betisJauh: true, kakiJauh: true,
};
const MIME_TYPES: Record<string, true> = { "image/png": true, "image/jpeg": true, "image/webp": true };
type Row = Record<string, unknown>;

function invalid(path: string, reason: string): never {
  throw new Error(`Dokumen proyek tidak valid (${path}): ${reason}.`);
}
function row(value: unknown, path: string): Row {
  if (value === null || typeof value !== "object" || Array.isArray(value)) invalid(path, "harus berupa objek");
  return value as Row;
}
function text(value: unknown, path: string): string {
  if (typeof value !== "string" || !value.trim()) invalid(path, "harus berupa teks yang tidak kosong");
  return value;
}
function finite(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) invalid(path, "harus berupa angka finite");
  return value;
}
function bounded(value: unknown, path: string, min: number, max: number): number {
  const n = finite(value, path);
  if (n < min || n > max) invalid(path, `harus berada pada rentang ${min}–${max}`);
  return n;
}
function positive(value: unknown, path: string, max: number): number {
  const n = finite(value, path);
  if (n <= 0 || n > max) invalid(path, `harus lebih besar dari 0 dan tidak melebihi ${max}`);
  return n;
}
function integer(value: unknown, path: string, min: number, max: number): number {
  const n = finite(value, path);
  if (!Number.isSafeInteger(n) || n < min || n > max) invalid(path, `harus berupa bilangan bulat ${min}–${max}`);
  return n;
}
function bool(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") invalid(path, "harus berupa boolean");
  return value;
}
function list(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) invalid(path, "harus berupa array");
  return value;
}
function uniqueId(value: unknown, path: string, ids: Set<string>): string {
  const id = text(value, path);
  if (ids.has(id)) invalid(path, `ID duplikat “${id}”`);
  ids.add(id);
  return id;
}
function ref(value: unknown, path: string, ids: Set<string>): void {
  const id = text(value, path);
  if (!ids.has(id)) invalid(path, `referensi “${id}” tidak ditemukan`);
}
function validateFrame(value: unknown, path: string, assetIds: Set<string>, ids: Set<string>): void {
  const f = row(value, path);
  uniqueId(f.id, `${path}.id`, ids);
  ref(f.assetId, `${path}.assetId`, assetIds);
  integer(f.duration, `${path}.duration`, 1, MAX_EXPOSURE_DURATION);
  for (const key of ["offsetX", "offsetY"]) {
    const offset = f[key];
    if (offset !== undefined && Math.abs(finite(offset, `${path}.${key}`)) > MAX_EXPOSURE_OFFSET) {
      invalid(`${path}.${key}`, `harus berada di antara ${-MAX_EXPOSURE_OFFSET} dan ${MAX_EXPOSURE_OFFSET}`);
    }
  }
}

function validateIKPoint(value: unknown, path: string): void {
  const point = row(value, path);
  bounded(point.x, `${path}.x`, -MAX_IK_COORD, MAX_IK_COORD);
  bounded(point.y, `${path}.y`, -MAX_IK_COORD, MAX_IK_COORD);
}

function validateIKTracks(
  value: unknown,
  path: string,
  duration: number,
  parentById: Map<string, string | null>,
  clipEntityIds: Set<string>,
): void {
  const tracks = list(value, path);
  if (!tracks.length) invalid(path, "daftar constraint IK tidak boleh kosong");
  const controlledBones = new Set<string>();
  for (const [i, value] of tracks.entries()) {
    const trackPath = `${path}[${i}]`;
    const track = row(value, trackPath);
    const lowerPath = `${trackPath}.lowerBoneId`;
    const upperPath = `${trackPath}.upperBoneId`;
    const lower = text(track.lowerBoneId, lowerPath);
    const upper = text(track.upperBoneId, upperPath);
    if (!parentById.has(lower)) invalid(lowerPath, `referensi “${lower}” tidak ditemukan`);
    if (!parentById.has(upper)) invalid(upperPath, `referensi “${upper}” tidak ditemukan`);
    if (parentById.get(lower) !== upper) invalid(upperPath, "harus menjadi induk langsung tulang bawah");
    if (controlledBones.has(lower) || controlledBones.has(upper)) {
      invalid(trackPath, "tulang tidak boleh dikendalikan oleh beberapa constraint IK dalam satu clip");
    }
    controlledBones.add(lower);
    controlledBones.add(upper);
    for (const field of ["upperLimit", "lowerLimit"]) {
      if (track[field] === undefined) continue;
      const limitPath = `${trackPath}.${field}`;
      const limit = row(track[field], limitPath);
      const min = bounded(limit.min, `${limitPath}.min`, -180, 180);
      const max = bounded(limit.max, `${limitPath}.max`, -180, 180);
      if (min > max) invalid(limitPath, "min tidak boleh lebih besar dari max");
    }
    const keys = list(track.keys, `${trackPath}.keys`);
    if (!keys.length) invalid(`${trackPath}.keys`, "constraint IK harus memiliki setidaknya satu keyframe");
    const frames = new Set<number>();
    for (const [j, value] of keys.entries()) {
      const keyPath = `${trackPath}.keys[${j}]`;
      const key = row(value, keyPath);
      const id = text(key.id, `${keyPath}.id`);
      if (clipEntityIds.has(id)) invalid(`${keyPath}.id`, "ID keyframe duplikat dalam clip");
      clipEntityIds.add(id);
      const frame = integer(key.frame, `${keyPath}.frame`, 0, duration - 1);
      if (frames.has(frame)) invalid(`${keyPath}.frame`, "keyframe duplikat pada track/frame");
      frames.add(frame);
      validateIKPoint(key.target, `${keyPath}.target`);
      if (key.pole !== null) validateIKPoint(key.pole, `${keyPath}.pole`);
      bounded(key.blend, `${keyPath}.blend`, 0, 1);
      bool(key.locked, `${keyPath}.locked`);
      if (typeof key.interp !== "string" || !Object.hasOwn(INTERPOLATIONS, key.interp)) invalid(`${keyPath}.interp`, "interpolasi tidak didukung");
    }
  }
}

function validateMeshPoint(point: Row, path: string): void {
  bounded(point.x, `${path}.x`, -MESH_COORD_LIMIT, MESH_COORD_LIMIT);
  bounded(point.y, `${path}.y`, -MESH_COORD_LIMIT, MESH_COORD_LIMIT);
}

function validateMesh(mesh: Row, path: string, boneIds: Set<string>): number {
  const rawVertices = list(mesh.vertices, `${path}.vertices`);
  if (rawVertices.length < 3 || rawVertices.length > MAX_MESH_VERTICES) {
    invalid(`${path}.vertices`, `mesh harus memiliki 3–${MAX_MESH_VERTICES} vertex`);
  }
  const uvs = Array.from(rawVertices, (value, i) => {
    const vertexPath = `${path}.vertices[${i}]`;
    const vertex = row(value, vertexPath);
    validateMeshPoint(vertex, vertexPath);
    const u = bounded(vertex.u, `${vertexPath}.u`, 0, 1);
    const v = bounded(vertex.v, `${vertexPath}.v`, 0, 1);
    const weights = list(vertex.weights, `${vertexPath}.weights`);
    if (weights.length > MAX_MESH_INFLUENCES) {
      invalid(`${vertexPath}.weights`, `hanya boleh memiliki hingga ${MAX_MESH_INFLUENCES} pengaruh tulang`);
    }
    const seen = new Set<string>();
    let total = 0;
    for (const [j, value] of weights.entries()) {
      const weightPath = `${vertexPath}.weights[${j}]`;
      const weight = row(value, weightPath);
      const boneId = text(weight.boneId, `${weightPath}.boneId`);
      ref(boneId, `${weightPath}.boneId`, boneIds);
      if (seen.has(boneId)) invalid(`${weightPath}.boneId`, "pengaruh tulang duplikat");
      seen.add(boneId);
      total += bounded(weight.weight, `${weightPath}.weight`, 0, 1);
    }
    if (total > 1 + Number.EPSILON) invalid(`${vertexPath}.weights`, "jumlah bobot tidak boleh melebihi 1");
    return { u, v };
  });
  const triangles = list(mesh.triangles, `${path}.triangles`);
  if (!triangles.length || triangles.length > MAX_MESH_TRIANGLES) {
    invalid(`${path}.triangles`, `mesh harus memiliki 1–${MAX_MESH_TRIANGLES} segitiga`);
  }
  const faces = new Set<string>();
  for (const [i, value] of triangles.entries()) {
    const trianglePath = `${path}.triangles[${i}]`;
    const indices = list(value, trianglePath);
    if (indices.length !== 3) invalid(trianglePath, "segitiga harus memiliki tiga indeks");
    const a = integer(indices[0], `${trianglePath}[0]`, 0, uvs.length - 1);
    const b = integer(indices[1], `${trianglePath}[1]`, 0, uvs.length - 1);
    const c = integer(indices[2], `${trianglePath}[2]`, 0, uvs.length - 1);
    if (a === b || b === c || a === c) invalid(trianglePath, "indeks segitiga harus berbeda");
    const low = Math.min(a, b, c);
    const high = Math.max(a, b, c);
    const face = `${low},${a + b + c - low - high},${high}`;
    if (faces.has(face)) invalid(trianglePath, "segitiga duplikat");
    faces.add(face);
    const uvA = uvs[a]!;
    const uvB = uvs[b]!;
    const uvC = uvs[c]!;
    if ((uvB.u - uvA.u) * (uvC.v - uvA.v) === (uvB.v - uvA.v) * (uvC.u - uvA.u)) {
      invalid(trianglePath, "segitiga UV tidak boleh memiliki luas nol");
    }
  }
  return uvs.length;
}

function validateAttachment(value: unknown, path: string, assetIds: Set<string>, boneIds: Set<string>): number | undefined {
  const a = row(value, path);
  if (a.kind === "sprite" || a.kind === "mesh") {
    if (a.frames !== undefined || a.loop !== undefined) invalid(path, `${a.kind} tidak boleh memuat properti sequence`);
    ref(a.assetId, `${path}.assetId`, assetIds);
    return a.kind === "mesh" ? validateMesh(a, path, boneIds) : undefined;
  }
  if (a.kind === "sequence") {
    if (a.assetId !== undefined) invalid(path, "sequence tidak boleh memuat assetId sprite");
    bool(a.loop, `${path}.loop`);
    const frames = list(a.frames, `${path}.frames`);
    if (!frames.length) invalid(`${path}.frames`, "sequence harus memiliki setidaknya satu exposure");
    const ids = new Set<string>();
    frames.forEach((frame, i) => validateFrame(frame, `${path}.frames[${i}]`, assetIds, ids));
    return;
  }
  invalid(`${path}.kind`, "jenis attachment tidak didukung");
}

function validateAsset(value: unknown, path: string, sourceIds: Set<string>, sourceAssets: Map<string, Row>): void {
  const a = row(value, path);
  text(a.id, `${path}.id`);
  text(a.name, `${path}.name`);
  const width = integer(a.width, `${path}.width`, 1, MAX_ASSET_EDGE);
  const height = integer(a.height, `${path}.height`, 1, MAX_ASSET_EDGE);
  if (width * height > MAX_ASSET_PIXELS) invalid(path, "luas aset melebihi batas yang wajar");
  if (a.kind === "blob") {
    text(a.blobKey, `${path}.blobKey`);
    if (a.proceduralId !== undefined) invalid(`${path}.proceduralId`, "tidak diperbolehkan untuk aset blob");
    if (a.mime !== undefined && (typeof a.mime !== "string" || !Object.hasOwn(MIME_TYPES, a.mime))) invalid(`${path}.mime`, "tipe MIME tidak didukung");
  } else if (a.kind === "procedural") {
    text(a.proceduralId, `${path}.proceduralId`);
    if (a.blobKey !== undefined) invalid(`${path}.blobKey`, "tidak diperbolehkan untuk aset procedural");
    if (a.mime !== undefined && (typeof a.mime !== "string" || !Object.hasOwn(MIME_TYPES, a.mime))) invalid(`${path}.mime`, "tipe MIME tidak didukung");
  } else invalid(`${path}.kind`, "jenis aset tidak didukung");
  if (a.generatedCel !== undefined && (a.generatedCel !== true || a.kind !== "blob")) {
    invalid(`${path}.generatedCel`, "hanya dapat menandai gambar cel blob");
  }
  if (a.slice !== undefined) {
    if (a.kind !== "blob") invalid(`${path}.slice`, "hanya dapat digunakan oleh aset blob");
    const s = row(a.slice, `${path}.slice`);
    ref(s.sourceId, `${path}.slice.sourceId`, sourceIds);
    if (s.kind !== "kotak" && s.kind !== "polygon" && s.kind !== "mask") invalid(`${path}.slice.kind`, "jenis irisan tidak didukung");
    const rect = row(s.rect, `${path}.slice.rect`);
    const x = finite(rect.x, `${path}.slice.rect.x`); const y = finite(rect.y, `${path}.slice.rect.y`);
    const rectWidth = positive(rect.width, `${path}.slice.rect.width`, MAX_ASSET_EDGE);
    const rectHeight = positive(rect.height, `${path}.slice.rect.height`, MAX_ASSET_EDGE);
    const sourceAsset = sourceAssets.get(s.sourceId as string);
    if (x < 0 || y < 0 || x + rectWidth > (sourceAsset?.width as number) || y + rectHeight > (sourceAsset?.height as number)) invalid(`${path}.slice.rect`, "persegi irisan berada di luar dimensi aset sumber");
    finite(s.canvasOffsetX, `${path}.slice.canvasOffsetX`); finite(s.canvasOffsetY, `${path}.slice.canvasOffsetY`);
    if (s.kind === "polygon" && s.polygon === undefined) invalid(`${path}.slice.polygon`, "wajib untuk irisan polygon");
    if (s.kind !== "polygon" && s.polygon !== undefined) invalid(`${path}.slice.polygon`, "hanya berlaku untuk irisan polygon");
    if (s.polygon !== undefined) {
      const points = list(s.polygon, `${path}.slice.polygon`);
      if (points.length < 3) invalid(`${path}.slice.polygon`, "polygon harus memiliki sedikitnya tiga titik");
      points.forEach((point, i) => {
        const pointPath = `${path}.slice.polygon[${i}]`;
        const p = row(point, pointPath);
        const pointX = finite(p.x, `${pointPath}.x`);
        const pointY = finite(p.y, `${pointPath}.y`);
        if (pointX < x || pointX > x + rectWidth) invalid(`${pointPath}.x`, "harus berada di dalam persegi irisan");
        if (pointY < y || pointY > y + rectHeight) invalid(`${pointPath}.y`, "harus berada di dalam persegi irisan");
      });
    }
  }
}

export function parseProjectDoc(value: unknown): ProjectDoc {
  const doc = row(decodeProjectDocument(value), "dokumen");
  if (doc.schemaVersion !== 1) invalid("schemaVersion", "versi dokumen tidak didukung; gunakan migrateProjectDoc untuk dokumen lama");
  return validateV1(doc);
}

/** Explicit deterministic upgrade for documents predating schemaVersion 1. */
export function migrateProjectDoc(value: unknown): ProjectDoc {
  const doc = row(decodeProjectDocument(value), "dokumen");
  if (doc.schemaVersion === 1) return validateV1(doc);
  if (doc.schemaVersion !== undefined) {
    const version = finite(doc.schemaVersion, "schemaVersion");
    if (!Number.isSafeInteger(version) || version < 0 || version > 1) invalid("schemaVersion", "versi dokumen tidak didukung");
  }
  return validateV1({ ...doc, schemaVersion: 1 });
}

function decodeProjectDocument(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    invalid("dokumen", "teks bukan JSON yang valid");
  }
}

function validateV1(doc: Row): ProjectDoc {
  text(doc.name, "name");
  const width = integer(doc.width, "width", 1, MAX_CANVAS_EDGE);
  const height = integer(doc.height, "height", 1, MAX_CANVAS_EDGE);
  if (width * height > MAX_CANVAS_PIXELS) invalid("width/height", "luas kanvas melebihi batas yang wajar");
  integer(doc.fps, "fps", 1, MAX_FPS);
  if (doc.background !== null && (typeof doc.background !== "string" || !doc.background.trim())) invalid("background", "harus berupa teks yang tidak kosong atau null");

  const sourcesRaw = doc.artworkSources === undefined ? [] : list(doc.artworkSources, "artworkSources");
  const ids = new Set<string>();
  const sourceIds = new Set<string>();
  const sourceRows: Row[] = [];
  sourcesRaw.forEach((value, i) => {
    const path = `artworkSources[${i}]`;
    const source = row(value, path);
    const id = uniqueId(source.id, `${path}.id`, ids);
    sourceIds.add(id);
    text(source.name, `${path}.name`);
    text(source.assetId, `${path}.assetId`);
    finite(source.x, `${path}.x`); finite(source.y, `${path}.y`);
    positive(source.scale, `${path}.scale`, 1_000_000);
    sourceRows.push(source);
  });

  const assetRows = list(doc.assets, "assets").map((v, i) => row(v, `assets[${i}]`));
  const assetIds = new Set<string>();
  assetRows.forEach((asset, i) => {
    const id = uniqueId(asset.id, `assets[${i}].id`, ids);
    assetIds.add(id);
  });
  if (doc.backgroundLayer !== undefined) {
    const layer = row(doc.backgroundLayer, "backgroundLayer");
    ref(layer.assetId, "backgroundLayer.assetId", assetIds);
    if (layer.fit !== "cover" && layer.fit !== "contain" && layer.fit !== "stretch") {
      invalid("backgroundLayer.fit", "harus cover, contain atau stretch");
    }
    const opacity = finite(layer.opacity, "backgroundLayer.opacity");
    if (opacity < 0 || opacity > 1) invalid("backgroundLayer.opacity", "harus berada pada rentang 0–1");
  }
  const audioAssets = new Map<string, number>();
  const audioRows = doc.audioAssets === undefined ? [] : list(doc.audioAssets, "audioAssets");
  if (audioRows.length > 1000) invalid("audioAssets", "maksimal 1.000 berkas audio");
  audioRows.forEach((value, index) => {
    const path = `audioAssets[${index}]`;
    const asset = row(value, path);
    const id = uniqueId(asset.id, `${path}.id`, ids);
    text(asset.name, `${path}.name`);
    text(asset.blobKey, `${path}.blobKey`);
    if (asset.mime !== "audio/wav") invalid(`${path}.mime`, "hanya WAV yang didukung");
    audioAssets.set(id, positive(asset.duration, `${path}.duration`, 3600));
  });
  const sourceAssets = new Map<string, Row>();
  sourceRows.forEach((source, i) => {
    ref(source.assetId, `artworkSources[${i}].assetId`, assetIds);
    const sourceAsset = assetRows.find((asset) => asset.id === source.assetId);
    if (sourceAsset?.kind !== "blob") invalid(`artworkSources[${i}].assetId`, "sumber artwork harus merujuk aset blob");
    sourceAssets.set(source.id as string, sourceAsset);
  });
  assetRows.forEach((asset, i) => validateAsset(asset, `assets[${i}]`, sourceIds, sourceAssets));

  const boneRows = list(doc.bones, "bones").map((v, i) => row(v, `bones[${i}]`));
  const boneIds = new Set<string>();
  boneRows.forEach((bone, i) => {
    const path = `bones[${i}]`;
    boneIds.add(uniqueId(bone.id, `${path}.id`, ids));
    text(bone.name, `${path}.name`);
    if (bone.parentId !== null) text(bone.parentId, `${path}.parentId`);
    finite(bone.restX, `${path}.restX`); finite(bone.restY, `${path}.restY`);
    finite(bone.restRotation, `${path}.restRotation`);
    const length = finite(bone.length, `${path}.length`);
    if (length < 0 || length > 1_000_000) invalid(`${path}.length`, "harus berada pada rentang 0–1000000");
    if (bone.presetRoles !== undefined) {
      const roles = list(bone.presetRoles, `${path}.presetRoles`);
      const seen = new Set<string>();
      roles.forEach((role, j) => {
        if (typeof role !== "string" || !Object.hasOwn(BONE_ROLES, role)) invalid(`${path}.presetRoles[${j}]`, "peran tulang tidak dikenal");
        if (seen.has(role)) invalid(`${path}.presetRoles[${j}]`, "peran tulang duplikat");
        seen.add(role);
      });
    }
  });
  const parentById = new Map<string, string | null>();
  boneRows.forEach((bone, i) => {
    const id = text(bone.id, `bones[${i}].id`);
    const parentId = bone.parentId === null ? null : text(bone.parentId, `bones[${i}].parentId`);
    if (parentId !== null) ref(parentId, `bones[${i}].parentId`, boneIds);
    parentById.set(id, parentId);
  });
  const complete = new Set<string>();
  for (const id of boneIds) {
    const chain = new Set<string>();
    let cursor: string | null = id;
    while (cursor !== null && !complete.has(cursor)) {
      if (chain.has(cursor)) invalid("bones", `hierarki memiliki siklus pada “${cursor}”`);
      chain.add(cursor);
      cursor = parentById.get(cursor) ?? null;
    }
    for (const item of chain) complete.add(item);
  }

  const slotRows = list(doc.slots, "slots").map((v, i) => row(v, `slots[${i}]`));
  const slotIds = new Set<string>();
  const slotById = new Map<string, Row>();
  const meshVertexCounts = new Map<string, number>();
  slotRows.forEach((slot, i) => {
    const path = `slots[${i}]`;
    const id = uniqueId(slot.id, `${path}.id`, ids);
    slotIds.add(id); slotById.set(id, slot);
    text(slot.name, `${path}.name`);
    if (slot.boneId !== null) ref(slot.boneId, `${path}.boneId`, boneIds);
    for (const key of ["visible", "locked"]) bool(slot[key], `${path}.${key}`);
    for (const key of ["z", "x", "y", "rotation", "scaleX", "scaleY", "opacity", "pivotX", "pivotY"]) finite(slot[key], `${path}.${key}`);
    if ((slot.opacity as number) < 0 || (slot.opacity as number) > 1) invalid(`${path}.opacity`, "harus berada pada rentang 0–1");
    if ((slot.pivotX as number) < 0 || (slot.pivotX as number) > 1 || (slot.pivotY as number) < 0 || (slot.pivotY as number) > 1) invalid(path, "pivot harus berada pada rentang 0–1");
    if (slot.partRole !== undefined && (typeof slot.partRole !== "string" || !Object.hasOwn(PART_ROLES, slot.partRole))) invalid(`${path}.partRole`, "peran bagian tidak dikenal");
    if (slot.sourceId !== undefined) ref(slot.sourceId, `${path}.sourceId`, sourceIds);
    const vertexCount = validateAttachment(slot.attachment, `${path}.attachment`, assetIds, boneIds);
    if (vertexCount !== undefined) meshVertexCounts.set(id, vertexCount);
  });

  const clipRows = list(doc.clips, "clips").map((v, i) => row(v, `clips[${i}]`));
  if (!clipRows.length) invalid("clips", "harus memiliki setidaknya satu clip");
  const clipIds = new Set<string>();
  clipRows.forEach((clip, i) => {
    const path = `clips[${i}]`;
    clipIds.add(uniqueId(clip.id, `${path}.id`, ids));
    text(clip.name, `${path}.name`);
    const duration = integer(clip.duration, `${path}.duration`, 1, MAX_CLIP_DURATION);
    bool(clip.loop, `${path}.loop`);
    const trackRows = list(clip.tracks, `${path}.tracks`).map((v, j) => row(v, `${path}.tracks[${j}]`));
    const trackedBones = new Set<string>();
    const clipEntityIds = new Set<string>();
    if (clip.cameraKeys !== undefined) {
      const frames = new Set<number>();
      list(clip.cameraKeys, `${path}.cameraKeys`).forEach((value, i) => {
        const keyPath = `${path}.cameraKeys[${i}]`;
        const key = row(value, keyPath);
        uniqueId(key.id, `${keyPath}.id`, clipEntityIds);
        const frame = integer(key.frame, `${keyPath}.frame`, 0, duration - 1);
        if (frames.has(frame)) invalid(`${keyPath}.frame`, "key kamera duplikat");
        frames.add(frame);
        for (const axis of ["x", "y"] as const) {
          if (Math.abs(finite(key[axis], `${keyPath}.${axis}`)) > MAX_IK_COORD) invalid(`${keyPath}.${axis}`, "di luar batas kamera");
        }
        const zoom = finite(key.zoom, `${keyPath}.zoom`);
        if (zoom < 0.125 || zoom > 8) invalid(`${keyPath}.zoom`, "harus berada pada rentang 0,125–8");
        if (typeof key.interp !== "string" || !Object.hasOwn(INTERPOLATIONS, key.interp)) invalid(`${keyPath}.interp`, "interpolasi tidak didukung");
      });
    }
    if (clip.audio !== undefined) {
      const audio = row(clip.audio, `${path}.audio`);
      const id = text(audio.assetId, `${path}.audio.assetId`);
      const audioDuration = audioAssets.get(id);
      if (audioDuration === undefined) invalid(`${path}.audio.assetId`, "audio tidak ditemukan");
      integer(audio.startFrame, `${path}.audio.startFrame`, 0, duration - 1);
      const offset = finite(audio.offsetSeconds, `${path}.audio.offsetSeconds`);
      if (offset < 0 || offset >= audioDuration) invalid(`${path}.audio.offsetSeconds`, "harus berada sebelum akhir audio");
      const gain = finite(audio.gain, `${path}.audio.gain`);
      if (gain < 0 || gain > 1) invalid(`${path}.audio.gain`, "harus berada pada rentang 0–1");
      bool(audio.muted, `${path}.audio.muted`);
    }
    trackRows.forEach((track, j) => {
      const trackPath = `${path}.tracks[${j}]`;
      ref(track.boneId, `${trackPath}.boneId`, boneIds);
      if (trackedBones.has(track.boneId as string)) invalid(`${trackPath}.boneId`, "track tulang duplikat");
      trackedBones.add(track.boneId as string);
      const keyRows = list(track.keys, `${trackPath}.keys`);
      const frames = new Set<number>();
      keyRows.forEach((value, k) => {
        const keyPath = `${trackPath}.keys[${k}]`;
        const key = row(value, keyPath);
        const id = text(key.id, `${keyPath}.id`);
        if (clipEntityIds.has(id)) invalid(`${keyPath}.id`, "ID keyframe duplikat dalam clip");
        clipEntityIds.add(id);
        const frame = integer(key.frame, `${keyPath}.frame`, 0, duration - 1);
        if (frames.has(frame)) invalid(`${keyPath}.frame`, "keyframe duplikat pada track/frame");
        frames.add(frame);
        finite(key.x, `${keyPath}.x`); finite(key.y, `${keyPath}.y`); finite(key.rotation, `${keyPath}.rotation`);
        if (typeof key.interp !== "string" || !Object.hasOwn(INTERPOLATIONS, key.interp)) invalid(`${keyPath}.interp`, "interpolasi tidak didukung");
        if (key.rotationMode !== undefined && (typeof key.rotationMode !== "string" || !Object.hasOwn(ROTATION_MODES, key.rotationMode))) invalid(`${keyPath}.rotationMode`, "mode rotasi tidak didukung");
      });
    });
    const slotTrackRows = clip.slotTracks === undefined
      ? []
      : list(clip.slotTracks, `${path}.slotTracks`).map((value, j) => row(value, `${path}.slotTracks[${j}]`));
    const trackedSlots = new Set<string>();
    slotTrackRows.forEach((track, j) => {
      const trackPath = `${path}.slotTracks[${j}]`;
      ref(track.slotId, `${trackPath}.slotId`, slotIds);
      if (trackedSlots.has(track.slotId as string)) invalid(`${trackPath}.slotId`, "track slot duplikat");
      trackedSlots.add(track.slotId as string);
      const keyRows = list(track.keys, `${trackPath}.keys`);
      const frames = new Set<number>();
      keyRows.forEach((value, k) => {
        const keyPath = `${trackPath}.keys[${k}]`;
        const key = row(value, keyPath);
        const id = text(key.id, `${keyPath}.id`);
        if (clipEntityIds.has(id)) invalid(`${keyPath}.id`, "ID keyframe duplikat dalam clip");
        clipEntityIds.add(id);
        const frame = integer(key.frame, `${keyPath}.frame`, 0, duration - 1);
        if (frames.has(frame)) invalid(`${keyPath}.frame`, "keyframe duplikat pada track/frame");
        frames.add(frame);
        for (const field of ["x", "y", "rotation", "scaleX", "scaleY", "opacity"]) finite(key[field], `${keyPath}.${field}`);
        if ((key.opacity as number) < 0 || (key.opacity as number) > 1) invalid(`${keyPath}.opacity`, "harus berada pada rentang 0–1");
        if (typeof key.interp !== "string" || !Object.hasOwn(INTERPOLATIONS, key.interp)) invalid(`${keyPath}.interp`, "interpolasi tidak didukung");
        if (key.rotationMode !== undefined && (typeof key.rotationMode !== "string" || !Object.hasOwn(ROTATION_MODES, key.rotationMode))) invalid(`${keyPath}.rotationMode`, "mode rotasi tidak didukung");
      });
    });
    if (clip.meshTracks !== undefined) {
      const trackedMeshes = new Set<string>();
      for (const [j, value] of list(clip.meshTracks, `${path}.meshTracks`).entries()) {
        const trackPath = `${path}.meshTracks[${j}]`;
        const track = row(value, trackPath);
        const slotId = text(track.slotId, `${trackPath}.slotId`);
        ref(slotId, `${trackPath}.slotId`, slotIds);
        const vertexCount = meshVertexCounts.get(slotId);
        if (vertexCount === undefined) invalid(`${trackPath}.slotId`, "track deformasi hanya berlaku untuk slot mesh");
        if (trackedMeshes.has(slotId)) invalid(`${trackPath}.slotId`, "track mesh duplikat");
        trackedMeshes.add(slotId);
        const frames = new Set<number>();
        for (const [k, value] of list(track.keys, `${trackPath}.keys`).entries()) {
          const keyPath = `${trackPath}.keys[${k}]`;
          const key = row(value, keyPath);
          const id = text(key.id, `${keyPath}.id`);
          if (clipEntityIds.has(id)) invalid(`${keyPath}.id`, "ID keyframe duplikat dalam clip");
          clipEntityIds.add(id);
          const frame = integer(key.frame, `${keyPath}.frame`, 0, duration - 1);
          if (frames.has(frame)) invalid(`${keyPath}.frame`, "keyframe duplikat pada track/frame");
          frames.add(frame);
          if (typeof key.interp !== "string" || !Object.hasOwn(INTERPOLATIONS, key.interp)) invalid(`${keyPath}.interp`, "interpolasi tidak didukung");
          const offsets = list(key.offsets, `${keyPath}.offsets`);
          if (offsets.length !== vertexCount) invalid(`${keyPath}.offsets`, "jumlah offset harus sama dengan jumlah vertex mesh");
          for (const [n, offset] of offsets.entries()) {
            const offsetPath = `${keyPath}.offsets[${n}]`;
            validateMeshPoint(row(offset, offsetPath), offsetPath);
          }
        }
      }
    }
    if (clip.ikTracks !== undefined) {
      validateIKTracks(clip.ikTracks, `${path}.ikTracks`, duration, parentById, clipEntityIds);
    }
    const markerRows = list(clip.markers, `${path}.markers`);
    const markerFrames = new Set<number>();
    markerRows.forEach((value, j) => {
      const markerPath = `${path}.markers[${j}]`;
      const marker = row(value, markerPath);
      const id = text(marker.id, `${markerPath}.id`);
      if (clipEntityIds.has(id)) invalid(`${markerPath}.id`, "ID penanda duplikat dalam clip");
      clipEntityIds.add(id);
      const frame = integer(marker.frame, `${markerPath}.frame`, 0, duration - 1);
      if (markerFrames.has(frame)) invalid(`${markerPath}.frame`, "penanda duplikat pada frame");
      markerFrames.add(frame); text(marker.label, `${markerPath}.label`);
    });
    if (clip.sequenceOverrides !== undefined) {
      const overrides = row(clip.sequenceOverrides, `${path}.sequenceOverrides`);
      for (const [slotId, framesValue] of Object.entries(overrides)) {
        ref(slotId, `${path}.sequenceOverrides.${slotId}`, slotIds);
        const target = slotById.get(slotId);
        if (!target || row(target.attachment, `${path}.sequenceOverrides.${slotId}.attachment`).kind !== "sequence") invalid(`${path}.sequenceOverrides.${slotId}`, "override hanya berlaku untuk slot sequence");
        const frames = list(framesValue, `${path}.sequenceOverrides.${slotId}`);
        if (!frames.length) invalid(`${path}.sequenceOverrides.${slotId}`, "override sequence tidak boleh kosong");
        const localIds = new Set<string>();
        frames.forEach((frame, k) => validateFrame(frame, `${path}.sequenceOverrides.${slotId}[${k}]`, assetIds, localIds));
      }
    }
    if (clip.attachmentSwaps !== undefined) {
      const swaps = row(clip.attachmentSwaps, `${path}.attachmentSwaps`);
      for (const [slotId, values] of Object.entries(swaps)) {
        ref(slotId, `${path}.attachmentSwaps.${slotId}`, slotIds);
        if (row(slotById.get(slotId)?.attachment, `${path}.attachmentSwaps.${slotId}.attachment`).kind === "sequence") {
          invalid(`${path}.attachmentSwaps.${slotId}`, "pergantian attachment hanya berlaku untuk slot sprite atau mesh");
        }
        const entries = list(values, `${path}.attachmentSwaps.${slotId}`);
        const frames = new Set<number>();
        entries.forEach((value, j) => {
          const swapPath = `${path}.attachmentSwaps.${slotId}[${j}]`;
          const swap = row(value, swapPath);
          const frame = integer(swap.frame, `${swapPath}.frame`, 0, duration - 1);
          if (frames.has(frame)) invalid(`${swapPath}.frame`, "pergantian duplikat pada frame");
          frames.add(frame); ref(swap.assetId, `${swapPath}.assetId`, assetIds);
        });
      }
    }
  });
  ref(doc.activeClipId, "activeClipId", clipIds);
  if (doc.flipX !== undefined) bool(doc.flipX, "flipX");
  if (doc.facing !== undefined && doc.facing !== "depan" && doc.facing !== "kanan") invalid("facing", "arah karakter tidak didukung");
  if (doc.sampleVersion !== undefined) integer(doc.sampleVersion, "sampleVersion", 0, 1_000_000);
  return doc as unknown as ProjectDoc;
}
