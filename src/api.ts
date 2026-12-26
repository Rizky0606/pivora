// Local-first storage layer for Pivora.
//
// The editor talks to this module through a small async API
// (listProjects / getProject / createProject / saveProject / deleteProject /
// uploadAsset). Everything is persisted in the browser's IndexedDB:
//
//   - "projects" store: one record per project; `doc` is the serialized
//     editor document (bones, slots, attachments, clips, keyframes).
//   - "assets" store: imported image and WAV Blobs, keyed by `blobKey`.
//     The document only references blob keys, never base64.
//
// Asset URLs handed to the UI are object URLs created from the stored
// Blobs, so projects and images survive a page refresh with no server.

import { createProjectArchive, readProjectArchive } from "./projectArchive";
import { readImageFileDimensions } from "./imageLimits";
import { migrateProjectDoc, parseProjectDoc } from "./projectValidation";
import { blobKeysInSerializedDoc as blobKeysInDoc } from "./assetHistory";
import { readPcmWav, WAV_MIME } from "./audioMedia";
import type { ProjectDoc } from "./model";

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
const MAX_ASSET_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);

/** Object URLs already created for stored assets, reused across loads. */
const objectUrlCache = new Map<string, string>();
/** In-flight URL loads are shared so concurrent project loads create one URL. */
const objectUrlLoads = new Map<string, { promise: Promise<string | null>; token: object }>();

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
    try {
      const result = await run(tx.objectStore(storeName));
      await done;
      return result;
    } catch (error) {
      await done.catch(() => undefined);
      throw error;
    }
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

function revokeObjectUrls(blobKeys: readonly string[]): void {
  for (const key of blobKeys) {
    objectUrlLoads.delete(key);
    const url = objectUrlCache.get(key);
    if (!url) continue;
    URL.revokeObjectURL(url);
    objectUrlCache.delete(key);
  }
}

function deleteUnreferencedAssetsInTransaction(
  projectStore: IDBObjectStore,
  assetStore: IDBObjectStore,
  candidates: readonly string[],
  keep: ReadonlySet<string>,
): Promise<{ deleted: string[]; remaining: string[] }> {
  if (!candidates.length) return Promise.resolve({ deleted: [], remaining: [] });
  return new Promise((resolve, reject) => {
    const projectsRequest = projectStore.getAll() as IDBRequest<ProjectRecord[]>;
    projectsRequest.onerror = () => reject(projectsRequest.error ?? new Error("Gagal memeriksa referensi aset."));
    projectsRequest.onsuccess = () => {
      const used = new Set<string>();
      for (const project of projectsRequest.result) {
        for (const key of blobKeysInDoc(project.doc)) used.add(key);
      }
      const uniqueCandidates = [...new Set(candidates)].filter(Boolean);
      const eligible = uniqueCandidates.filter((key) => !keep.has(key) && !used.has(key));
      const remaining = uniqueCandidates.filter((key) => keep.has(key) || used.has(key));
      if (!eligible.length) {
        resolve({ deleted: [], remaining });
        return;
      }
      const deleted: string[] = [];
      let pending = eligible.length;
      for (const key of eligible) {
        const lookup = assetStore.get(key) as IDBRequest<AssetRecord | undefined>;
        lookup.onerror = () => reject(lookup.error ?? new Error("Gagal memeriksa aset yatim."));
        lookup.onsuccess = () => {
          if (!lookup.result) {
            pending -= 1;
            if (pending === 0) resolve({ deleted, remaining });
            return;
          }
          const request = assetStore.delete(key);
          request.onerror = () => reject(request.error ?? new Error("Gagal menghapus aset yatim."));
          request.onsuccess = () => {
            deleted.push(key);
            pending -= 1;
            if (pending === 0) resolve({ deleted, remaining });
          };
        };
      }
    };
  });
}

async function collectUnreferencedAssets(
  candidates: readonly string[],
  retainedBlobKeys: readonly string[] = [],
): Promise<{ deletedBlobKeys: string[]; remainingBlobKeys: string[] }> {
  if (!candidates.length) return { deletedBlobKeys: [], remainingBlobKeys: [] };
  const db = await openDb();
  let deleted: string[] = [];
  let remaining: string[] = [];
  try {
    const tx = db.transaction([PROJECTS_STORE, ASSETS_STORE], "readwrite");
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Transaksi pembersihan aset gagal."));
      tx.onabort = () => reject(tx.error ?? new Error("Transaksi pembersihan aset dibatalkan."));
    });
    const pendingDeletion = deleteUnreferencedAssetsInTransaction(
      tx.objectStore(PROJECTS_STORE),
      tx.objectStore(ASSETS_STORE),
      candidates,
      new Set(retainedBlobKeys),
    );
    [{ deleted, remaining }] = await Promise.all([pendingDeletion, done]);
  } finally {
    db.close();
  }
  revokeObjectUrls(deleted);
  return { deletedBlobKeys: deleted, remainingBlobKeys: remaining };
}

async function deleteProject(id: string, retainedBlobKeys: readonly string[] = []): Promise<void> {
  const db = await openDb();
  let deleted: string[] = [];
  try {
    const tx = db.transaction([PROJECTS_STORE, ASSETS_STORE], "readwrite");
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Transaksi penghapusan proyek gagal."));
      tx.onabort = () => reject(tx.error ?? new Error("Transaksi penghapusan proyek dibatalkan."));
    });
    const projectStore = tx.objectStore(PROJECTS_STORE);
    const assetStore = tx.objectStore(ASSETS_STORE);
    const removed = new Promise<void>((resolve, reject) => {
      const request = projectStore.get(id) as IDBRequest<ProjectRecord | undefined>;
      request.onerror = () => reject(request.error ?? new Error("Gagal membaca proyek untuk dihapus."));
      request.onsuccess = () => {
        const row = request.result;
        if (!row) {
          resolve();
          return;
        }
        projectStore.delete(id);
        void deleteUnreferencedAssetsInTransaction(
          projectStore,
          assetStore,
          blobKeysInDoc(row.doc),
          new Set(retainedBlobKeys),
        ).then((result) => {
          deleted = result.deleted;
          resolve();
        }, reject);
      };
    });
    await Promise.all([removed, done]);
  } finally {
    db.close();
  }
  revokeObjectUrls(deleted);
}

function assertValidDoc(docText: string): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(docText);
  } catch {
    throw new Error("Dokumen proyek tidak valid (bukan JSON).");
  }
  parseProjectDoc(parsed);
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

function generatedId(prefix: string): string {
  const random = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${Date.now().toString(36)}-${random}`;
}

async function exportProjectArchive(id: string): Promise<Blob> {
  const db = await openDb();
  try {
    const tx = db.transaction([PROJECTS_STORE, ASSETS_STORE], "readonly");
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Gagal membaca proyek untuk arsip."));
      tx.onabort = () => reject(tx.error ?? new Error("Pembacaan proyek untuk arsip dibatalkan."));
    });
    void done.catch(() => undefined);
    const projectRequest = tx.objectStore(PROJECTS_STORE).get(id) as IDBRequest<ProjectRecord | undefined>;
    const readResult = new Promise<{
      project: ProjectRecord | undefined;
      doc: string;
      keys: string[];
      records: Array<AssetRecord | undefined>;
    }>((resolve, reject) => {
      projectRequest.onerror = () => reject(projectRequest.error ?? new Error("Gagal membaca proyek untuk arsip."));
      projectRequest.onsuccess = () => {
        const project = projectRequest.result;
        if (!project) {
          resolve({ project, doc: "", keys: [], records: [] });
          return;
        }
        try {
          const serializedDoc = JSON.stringify(migrateProjectDoc(JSON.parse(project.doc) as unknown));
          const keys = [...new Set(blobKeysInDoc(serializedDoc))];
          if (!keys.length) {
            resolve({ project, doc: serializedDoc, keys, records: [] });
            return;
          }
          const records: Array<AssetRecord | undefined> = new Array(keys.length);
          let pending = keys.length;
          const assetStore = tx.objectStore(ASSETS_STORE);
          keys.forEach((key, index) => {
            const request = assetStore.get(key) as IDBRequest<AssetRecord | undefined>;
            request.onerror = () => reject(request.error ?? new Error("Gagal membaca aset proyek untuk arsip."));
            request.onsuccess = () => {
              records[index] = request.result;
              pending -= 1;
              if (pending === 0) resolve({ project, doc: serializedDoc, keys, records });
            };
          });
        } catch (error) {
          reject(error);
        }
      };
    });
    let read: Awaited<typeof readResult>;
    try {
      read = await readResult;
      await done;
    } catch (error) {
      await done.catch(() => undefined);
      throw error;
    }
    const project = read.project;
    if (!project) throw new Error("Proyek tidak ditemukan untuk diekspor.");
    const assets = read.records.map((record, index) => {
      if (!record) throw new Error(`Aset proyek dengan kunci ${read.keys[index]} tidak ditemukan; arsip tidak dibuat.`);
      if (!record.blob || record.key !== read.keys[index]) throw new Error(`Data aset ${record.name} rusak; arsip tidak dibuat.`);
      return { blobKey: record.key, name: record.name, mimeType: record.mimeType, blob: record.blob };
    });
    return await createProjectArchive(project.name, read.doc, assets);
  } finally {
    db.close();
  }
}

async function importProjectArchive(file: Blob): Promise<{ id: string; name: string; doc: string }> {
  const archive = await readProjectArchive(file);
  const id = generatedId("proyek-import");
  const now = Date.now();
  const newKeys = archive.assets.map(() => generatedId("assets"));
  const keyByOld = new Map(archive.assets.map((asset, index) => [asset.oldKey, newKeys[index]!]));
  const parsed = JSON.parse(archive.doc) as ProjectDoc;
  for (const asset of parsed.assets) {
    if (asset.kind === "blob") asset.blobKey = keyByOld.get(asset.blobKey!)!;
  }
  for (const asset of parsed.audioAssets ?? []) asset.blobKey = keyByOld.get(asset.blobKey)!;
  const doc = JSON.stringify(parsed);
  const project: ProjectRecord = { id, name: archive.name, doc, createdAt: now, updatedAt: now };
  const assets: AssetRecord[] = archive.assets.map((asset, index) => ({
    key: newKeys[index]!, name: asset.name, mimeType: asset.mimeType, blob: asset.blob, createdAt: now,
  }));

  const db = await openDb();
  try {
    const tx = db.transaction([PROJECTS_STORE, ASSETS_STORE], "readwrite");
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("Transaksi impor arsip gagal; tidak ada perubahan yang disimpan."));
      tx.onabort = () => reject(tx.error ?? new Error("Transaksi impor arsip dibatalkan; tidak ada perubahan yang disimpan."));
    });
    void done.catch(() => undefined);
    const projectStore = tx.objectStore(PROJECTS_STORE);
    const assetStore = tx.objectStore(ASSETS_STORE);
    const requests = [
      projectStore.get(id) as IDBRequest<ProjectRecord | undefined>,
      ...newKeys.map((key) => assetStore.get(key) as IDBRequest<AssetRecord | undefined>),
    ];
    const collisions: Array<ProjectRecord | AssetRecord | undefined> = new Array(requests.length);
    let pending = requests.length;
    for (let index = 0; index < requests.length; index += 1) {
      const request = requests[index]!;
      request.onsuccess = () => {
        collisions[index] = request.result as ProjectRecord | AssetRecord | undefined;
        pending -= 1;
        if (pending !== 0) return;
        if (collisions.some(Boolean)) {
          try { tx.abort(); } catch { /* transaction may already be inactive */ }
          return;
        }
        try {
          projectStore.add(project);
          for (const asset of assets) assetStore.add(asset);
        } catch {
          try { tx.abort(); } catch { /* transaction may already be inactive */ }
        }
      };
    }
    try {
      await done;
    } catch (error) {
      if (collisions.some(Boolean)) throw new Error("Terjadi benturan ID/kunci penyimpanan saat impor. Silakan coba lagi.");
      throw error;
    }
    for (const asset of assets) {
      objectUrlCache.delete(asset.key);
    }
    return { id, name: archive.name, doc };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Arsip proyek tidak valid:")) throw error;
    if (error instanceof Error && error.message.includes("benturan ID/kunci")) throw error;
    throw new Error(`Gagal mengimpor arsip proyek secara utuh: ${error instanceof Error ? error.message : "kesalahan penyimpanan"}`);
  } finally {
    db.close();
  }
}

async function assetUrl(blobKey: string): Promise<string | null> {
  const cached = objectUrlCache.get(blobKey);
  if (cached) return cached;
  const loading = objectUrlLoads.get(blobKey);
  if (loading) return loading.promise;

  const token = {};
  const load = (async (): Promise<string | null> => {
    try {
      const record = await withStore(ASSETS_STORE, "readonly", (store) =>
        requestToPromise(store.get(blobKey) as IDBRequest<AssetRecord | undefined>),
      );
      if (!record || objectUrlLoads.get(blobKey)?.token !== token) return null;
      if (record.mimeType !== WAV_MIME) await readImageFileDimensions(record.blob);
      if (objectUrlLoads.get(blobKey)?.token !== token) return null;
      const url = URL.createObjectURL(record.blob);
      objectUrlCache.set(blobKey, url);
      return url;
    } finally {
      if (objectUrlLoads.get(blobKey)?.token === token) objectUrlLoads.delete(blobKey);
    }
  })();
  objectUrlLoads.set(blobKey, { promise: load, token });
  return load;
}

export const api = {
  /** Creates a portable .animproj copy; the caller must flush pending edits first. */
  async exportProjectArchive(args: { id: string }): Promise<Blob> {
    return exportProjectArchive(args.id);
  },

  /** Imports a validated .animproj as a new project with fresh asset keys. */
  async importProjectArchive(args: { file: Blob }): Promise<{ id: string; name: string; doc: string }> {
    return importProjectArchive(args.file);
  },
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

  /** Loads one project document plus object URLs for its assets. */
  async getProject(args: { id: string }): Promise<{
    id: string;
    name: string;
    doc: string;
    assetUrls: Record<string, string>;
    updatedAt: string;
  }> {
    const migrated = await withStore(PROJECTS_STORE, "readwrite", (store) =>
      new Promise<{ row: ProjectRecord; serializedDoc: string } | null>((resolve, reject) => {
        const request = store.get(args.id) as IDBRequest<ProjectRecord | undefined>;
        request.onerror = () => reject(request.error ?? new Error("Gagal membaca proyek."));
        request.onsuccess = () => {
          const row = request.result;
          if (!row) {
            resolve(null);
            return;
          }
          try {
            const projectDoc = migrateProjectDoc(JSON.parse(row.doc) as unknown);
            const serializedDoc = JSON.stringify(projectDoc);
            const migratedRow = serializedDoc === row.doc ? row : { ...row, doc: serializedDoc };
            if (migratedRow !== row) store.put(migratedRow);
            resolve({ row: migratedRow, serializedDoc });
          } catch (error) {
            reject(new Error(`Dokumen proyek tersimpan rusak: ${error instanceof Error ? error.message : "format tidak valid"}`));
          }
        };
      }),
    );
    if (!migrated) throw new Error("Proyek tidak ditemukan.");
    const { row, serializedDoc } = migrated;
    const assetUrls: Record<string, string> = {};
    for (const key of blobKeysInDoc(serializedDoc)) {
      // An absent blob leaves that image or track unavailable without blocking project load.
      const url = await assetUrl(key);
      if (url) assetUrls[key] = url;
    }
    return {
      id: row.id,
      name: row.name,
      doc: serializedDoc,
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
    const now = Date.now();
    const record: ProjectRecord = {
      id: args.id,
      name: args.name,
      doc: args.doc,
      createdAt: now,
      updatedAt: now,
    };
    const db = await openDb();
    try {
      const tx = db.transaction([PROJECTS_STORE, ASSETS_STORE], "readwrite");
      const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("Transaksi pembuatan proyek gagal."));
        tx.onabort = () => reject(tx.error ?? new Error("Transaksi pembuatan proyek dibatalkan."));
      });
      const projectStore = tx.objectStore(PROJECTS_STORE);
      const projectRequest = projectStore.get(args.id) as IDBRequest<ProjectRecord | undefined>;
      let collision = false;
      let missingAsset = false;
      projectRequest.onsuccess = () => {
        if (projectRequest.result) {
          collision = true;
          try { tx.abort(); } catch { /* transaction may already be inactive */ }
          return;
        }
        const keys = [...new Set(blobKeysInDoc(args.doc))];
        let pending = keys.length;
        const add = () => projectStore.add(record);
        if (!pending) {
          add();
          return;
        }
        const assetStore = tx.objectStore(ASSETS_STORE);
        for (const key of keys) {
          const assetRequest = assetStore.get(key) as IDBRequest<AssetRecord | undefined>;
          assetRequest.onsuccess = () => {
            if (!assetRequest.result) {
              missingAsset = true;
              try { tx.abort(); } catch { /* transaction may already be inactive */ }
              return;
            }
            pending -= 1;
            if (pending === 0) add();
          };
        }
      };
      try {
        await done;
      } catch (error) {
        if (collision) return { id: args.id, created: false };
        if (missingAsset) throw new Error("Aset tidak lagi tersedia; impor ulang sebelum membuat proyek.");
        throw error;
      }
      return { id: args.id, created: true };
    } finally {
      db.close();
    }
  },

  /** Saves (autosaves) the current editor document for a project. */
  async saveProject(args: {
    id: string;
    name: string;
    doc: string;
    retainedBlobKeys?: string[];
  }): Promise<{ ok: true; updatedAt: string }> {
    assertProjectInput(args.id, args.name, args.doc);
    const now = Date.now();
    const db = await openDb();
    try {
      const tx = db.transaction([PROJECTS_STORE, ASSETS_STORE], "readwrite");
      let missingAsset = false;
      let deleted: string[] = [];
      const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("Transaksi penyimpanan proyek gagal."));
        tx.onabort = () => reject(tx.error ?? new Error("Transaksi penyimpanan proyek dibatalkan."));
      });
      const projectStore = tx.objectStore(PROJECTS_STORE);
      const request = projectStore.get(args.id) as IDBRequest<ProjectRecord | undefined>;
      request.onsuccess = () => {
        const existing = request.result;
        if (!existing) {
          try { tx.abort(); } catch { /* transaction may already be inactive */ }
          return;
        }
        const previousKeys = new Set(blobKeysInDoc(existing.doc));
        const newlyReferencedKeys = [...new Set(blobKeysInDoc(args.doc))]
          .filter((key) => !previousKeys.has(key));
        let pending = newlyReferencedKeys.length;
        const write = () => {
          projectStore.put({ ...existing, name: args.name, doc: args.doc, updatedAt: now });
          const currentKeys = new Set(blobKeysInDoc(args.doc));
          const candidates = [...previousKeys].filter((key) => !currentKeys.has(key));
          void deleteUnreferencedAssetsInTransaction(
            projectStore,
            tx.objectStore(ASSETS_STORE),
            candidates,
            new Set(args.retainedBlobKeys ?? []),
          ).then((result) => {
            deleted = result.deleted;
          }, () => {
            try { tx.abort(); } catch { /* transaction may already be inactive */ }
          });
        };
        if (!pending) {
          write();
          return;
        }
        const assetStore = tx.objectStore(ASSETS_STORE);
        for (const key of newlyReferencedKeys) {
          const assetRequest = assetStore.get(key) as IDBRequest<AssetRecord | undefined>;
          assetRequest.onsuccess = () => {
            if (!assetRequest.result) {
              missingAsset = true;
              try { tx.abort(); } catch { /* transaction may already be inactive */ }
              return;
            }
            pending -= 1;
            if (pending === 0) write();
          };
        }
      };
      await done.catch((error: unknown) => {
        if (!request.result) throw new Error("Proyek tidak ditemukan.");
        if (missingAsset) throw new Error("Aset baru tidak lagi tersedia; impor ulang sebelum menyimpan.");
        throw error;
      });
      revokeObjectUrls(deleted);
      return { ok: true, updatedAt: new Date(now).toISOString() };
    } finally {
      db.close();
    }
  },

  /** Deletes a project and releases its unreferenced assets atomically. */
  async deleteProject(args: { id: string; retainedBlobKeys?: string[] }): Promise<{ ok: true }> {
    await deleteProject(args.id, args.retainedBlobKeys);
    return { ok: true };
  },

  /** Collects candidate blobs absent from every saved or retained document. */
  async collectUnreferencedAssets(args: {
    blobKeys: string[];
    retainedBlobKeys?: string[];
  }): Promise<{ deletedBlobKeys: string[]; remainingBlobKeys: string[] }> {
    return collectUnreferencedAssets(args.blobKeys, args.retainedBlobKeys);
  },

  /** Stores validated PCM WAV data with a canonical MIME, regardless of file-picker metadata. */
  async uploadAudio(args: { name: string; blob: Blob }): Promise<{ blobKey: string; url: string; duration: number }> {
    if (!args.name.trim()) throw new Error("Nama file WAV kosong.");
    const { duration } = await readPcmWav(args.blob);
    const blob = args.blob.type === WAV_MIME
      ? args.blob
      : args.blob.slice(0, args.blob.size, WAV_MIME);
    const blobKey = generatedId("audio");
    const record: AssetRecord = { key: blobKey, name: args.name, mimeType: WAV_MIME, blob, createdAt: Date.now() };
    await withStore(ASSETS_STORE, "readwrite", (store) => requestToPromise(store.add(record)));
    const url = URL.createObjectURL(blob);
    objectUrlCache.set(blobKey, url);
    return { blobKey, url, duration };
  },

  async readAudio(blobKey: string) {
    const record = await withStore(ASSETS_STORE, "readonly", (store) =>
      requestToPromise(store.get(blobKey) as IDBRequest<AssetRecord | undefined>),
    );
    if (!record || record.mimeType !== WAV_MIME) throw new Error("File WAV tidak tersedia; impor ulang audio klip.");
    return readPcmWav(record.blob);
  },

  /**
   * Stores one imported image (PNG/JPG/WebP, max ~10 MB) as a Blob in
   * IndexedDB and returns its key and an object URL for display.
   */
  async uploadAsset(args: {
    name: string;
    mimeType: string;
    blob: Blob;
  }): Promise<{ blobKey: string; url: string }> {
    if (!args.name) throw new Error("Nama file gambar kosong.");
    if (!ALLOWED_MIME.has(args.mimeType)) {
      throw new Error("Format gambar harus PNG, JPG, atau WebP.");
    }
    if (!(args.blob instanceof Blob) || args.blob.size === 0) {
      throw new Error("File gambar kosong atau rusak.");
    }
    if (args.blob.size > MAX_ASSET_BYTES) {
      throw new Error("Gambar lebih dari 10 MB. Kecilkan dulu, lalu impor lagi.");
    }
    await readImageFileDimensions(args.blob);
    const blob = args.blob.type === args.mimeType
      ? args.blob
      : args.blob.slice(0, args.blob.size, args.mimeType);
    const blobKey = `assets/${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 10)}`;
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
