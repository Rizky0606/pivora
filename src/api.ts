// Local-first storage layer for Pivora.
//
// The editor talks to this module through a small async API
// (listProjects / getProject / createProject / saveProject / deleteProject /
// uploadAsset). Everything is persisted in the browser's IndexedDB:
//
//   - "projects" store: one record per project; `doc` is the serialized
//     editor document (bones, slots, attachments, clips, keyframes).
//   - "assets" store: imported image bytes as Blobs, keyed by `blobKey`.
//     The document only references blob keys, never base64.
//
// Asset URLs handed to the UI are object URLs created from the stored
// Blobs, so projects and images survive a page refresh with no server.

export interface ProjectSummary {
  id: string;
  name: string;
  width: number;
  height: number;
  fps: number;
  updatedAt: string;
}

interface ProjectRecord {
  id: string;
  name: string;
  doc: string;
  createdAt: number;
  updatedAt: number;
}

interface AssetRecord {
  key: string;
  name: string;
  mimeType: string;
  blob: Blob;
  createdAt: number;
}

const DB_NAME = "pivora";
const DB_VERSION = 1;
const PROJECTS_STORE = "projects";
const ASSETS_STORE = "assets";
// ~10 MB of image bytes once base64-decoded.
const MAX_ASSET_BASE64_CHARS = 14_000_000;
const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);

/** Object URLs already created for stored assets, reused across loads. */
const objectUrlCache = new Map<string, string>();

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(
        new Error(
          "IndexedDB tidak tersedia di browser ini, jadi proyek tidak bisa disimpan.",
        ),
      );
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PROJECTS_STORE)) {
        db.createObjectStore(PROJECTS_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(ASSETS_STORE)) {
        db.createObjectStore(ASSETS_STORE, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Gagal membuka penyimpanan lokal."));
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Operasi penyimpanan lokal gagal."));
  });
}

async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const db = await openDb();
  try {
    const tx = db.transaction(storeName, mode);
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error("Transaksi penyimpanan lokal gagal."));
      tx.onabort = () =>
        reject(tx.error ?? new Error("Transaksi penyimpanan lokal dibatalkan."));
    });
    const result = await run(tx.objectStore(storeName));
    await done;
    return result;
  } finally {
    db.close();
  }
}

function docMeta(docText: string): { width: number; height: number; fps: number } {
  try {
    const parsed = JSON.parse(docText) as Record<string, unknown>;
    return {
      width: typeof parsed.width === "number" ? parsed.width : 1024,
      height: typeof parsed.height === "number" ? parsed.height : 1024,
      fps: typeof parsed.fps === "number" ? parsed.fps : 24,
    };
  } catch {
    return { width: 1024, height: 1024, fps: 24 };
  }
}

function blobKeysInDoc(docText: string): string[] {
  try {
    const parsed = JSON.parse(docText) as { assets?: unknown };
    if (!Array.isArray(parsed.assets)) return [];
    const keys: string[] = [];
    for (const asset of parsed.assets) {
      if (asset && typeof asset === "object") {
        const key = (asset as Record<string, unknown>).blobKey;
        if (typeof key === "string" && key) keys.push(key);
      }
    }
    return keys;
  } catch {
    return [];
  }
}

function assertValidDoc(docText: string): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(docText);
  } catch {
    throw new Error("Dokumen proyek tidak valid (bukan JSON).");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Dokumen proyek tidak valid.");
  }
  const doc = parsed as Record<string, unknown>;
  for (const field of ["assets", "bones", "slots", "clips"]) {
    if (!Array.isArray(doc[field])) {
      throw new Error(`Dokumen proyek tidak valid: kolom ${field} hilang.`);
    }
  }
}

function assertProjectInput(id: string, name: string, doc: string): void {
  if (!id) throw new Error("ID proyek kosong.");
  if (!name.trim()) throw new Error("Nama proyek tidak boleh kosong.");
  assertValidDoc(doc);
}

async function getAllProjects(): Promise<ProjectRecord[]> {
  return withStore(PROJECTS_STORE, "readonly", (store) =>
    requestToPromise(store.getAll() as IDBRequest<ProjectRecord[]>),
  );
}

async function getProjectRecord(id: string): Promise<ProjectRecord | undefined> {
  return withStore(PROJECTS_STORE, "readonly", (store) =>
    requestToPromise(store.get(id) as IDBRequest<ProjectRecord | undefined>),
  );
}

async function assetUrl(blobKey: string): Promise<string | null> {
  const cached = objectUrlCache.get(blobKey);
  if (cached) return cached;
  const record = await withStore(ASSETS_STORE, "readonly", (store) =>
    requestToPromise(store.get(blobKey) as IDBRequest<AssetRecord | undefined>),
  );
  if (!record) return null;
  const url = URL.createObjectURL(record.blob);
  objectUrlCache.set(blobKey, url);
  return url;
}

export const api = {
  /** Lists saved rigging projects, most recently edited first. */
  async listProjects(_args: Record<string, never>): Promise<{
    projects: ProjectSummary[];
  }> {
    const rows = await getAllProjects();
    rows.sort((a, b) => b.updatedAt - a.updatedAt);
    return {
      projects: rows.map((row) => ({
        id: row.id,
        name: row.name,
        ...docMeta(row.doc),
        updatedAt: new Date(row.updatedAt).toISOString(),
      })),
    };
  },

  /** Loads one project document plus object URLs for its image assets. */
  async getProject(args: { id: string }): Promise<{
    id: string;
    name: string;
    doc: string;
    assetUrls: Record<string, string>;
    updatedAt: string;
  }> {
    const row = await getProjectRecord(args.id);
    if (!row) throw new Error("Proyek tidak ditemukan.");
    const assetUrls: Record<string, string> = {};
    for (const key of blobKeysInDoc(row.doc)) {
      // A missing blob leaves the slot imageless; the doc still loads.
      const url = await assetUrl(key);
      if (url) assetUrls[key] = url;
    }
    return {
      id: row.id,
      name: row.name,
      doc: row.doc,
      assetUrls,
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  },

  /**
   * Creates a project from a serialized editor document.
   * If the id already exists, returns it unchanged.
   */
  async createProject(args: {
    id: string;
    name: string;
    doc: string;
  }): Promise<{ id: string; created: boolean }> {
    assertProjectInput(args.id, args.name, args.doc);
    const existing = await getProjectRecord(args.id);
    if (existing) return { id: existing.id, created: false };
    const now = Date.now();
    const record: ProjectRecord = {
      id: args.id,
      name: args.name,
      doc: args.doc,
      createdAt: now,
      updatedAt: now,
    };
    await withStore(PROJECTS_STORE, "readwrite", (store) =>
      requestToPromise(store.put(record)),
    );
    return { id: args.id, created: true };
  },

  /** Saves (autosaves) the current editor document for a project. */
  async saveProject(args: {
    id: string;
    name: string;
    doc: string;
  }): Promise<{ ok: true; updatedAt: string }> {
    assertProjectInput(args.id, args.name, args.doc);
    const existing = await getProjectRecord(args.id);
    if (!existing) throw new Error("Proyek tidak ditemukan.");
    const now = Date.now();
    const record: ProjectRecord = {
      ...existing,
      name: args.name,
      doc: args.doc,
      updatedAt: now,
    };
    await withStore(PROJECTS_STORE, "readwrite", (store) =>
      requestToPromise(store.put(record)),
    );
    return { ok: true, updatedAt: new Date(now).toISOString() };
  },

  /** Deletes a project and its imported image assets. */
  async deleteProject(args: { id: string }): Promise<{ ok: true }> {
    const row = await getProjectRecord(args.id);
    if (row) {
      const keys = blobKeysInDoc(row.doc);
      await withStore(PROJECTS_STORE, "readwrite", (store) =>
        requestToPromise(store.delete(args.id)),
      );
      // Only remove image bytes no remaining project references.
      const remaining = await getAllProjects();
      const stillUsed = new Set<string>();
      for (const other of remaining) {
        for (const key of blobKeysInDoc(other.doc)) stillUsed.add(key);
      }
      for (const key of keys) {
        if (stillUsed.has(key)) continue;
        try {
          await withStore(ASSETS_STORE, "readwrite", (store) =>
            requestToPromise(store.delete(key)),
          );
        } catch {
          // Best-effort blob cleanup; the project deletion is what matters.
        }
        const url = objectUrlCache.get(key);
        if (url) {
          URL.revokeObjectURL(url);
          objectUrlCache.delete(key);
        }
      }
    }
    return { ok: true };
  },

  /**
   * Stores one imported image (PNG/JPG/WebP, max ~10 MB) as a Blob in
   * IndexedDB and returns its key and an object URL for display.
   */
  async uploadAsset(args: {
    name: string;
    mimeType: string;
    dataBase64: string;
  }): Promise<{ blobKey: string; url: string }> {
    if (!args.name) throw new Error("Nama file gambar kosong.");
    if (!ALLOWED_MIME.has(args.mimeType)) {
      throw new Error("Format gambar harus PNG, JPG, atau WebP.");
    }
    if (args.dataBase64.length > MAX_ASSET_BASE64_CHARS) {
      throw new Error("Gambar lebih dari 10 MB. Kecilkan dulu, lalu impor lagi.");
    }
    let binary: string;
    try {
      binary = atob(args.dataBase64);
    } catch {
      throw new Error("Data gambar tidak valid.");
    }
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    if (bytes.length === 0) throw new Error("File gambar kosong atau rusak.");
    const blobKey = `assets/${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 10)}`;
    const blob = new Blob([bytes], { type: args.mimeType });
    const record: AssetRecord = {
      key: blobKey,
      name: args.name,
      mimeType: args.mimeType,
      blob,
      createdAt: Date.now(),
    };
    await withStore(ASSETS_STORE, "readwrite", (store) =>
      requestToPromise(store.put(record)),
    );
    const url = URL.createObjectURL(blob);
    objectUrlCache.set(blobKey, url);
    return { blobKey, url };
  },
};
