import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import { blobKeysInSerializedDoc, recordHistorySnapshot, retainedBlobKeys } from "./assetHistory";
import { blankDoc } from "./model";

const DB_NAME = "pivora";
const image = new Uint8Array(24);
image.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
image.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
new DataView(image.buffer).setUint32(16, 1);
new DataView(image.buffer).setUint32(20, 1);
const doc = (...blobKeys: string[]) => {
  const project = blankDoc(128, 128, 24, "Arsip tes");
  project.assets.push(...blobKeys.map((blobKey, index) => ({
    id: `asset-${index + 1}`,
    name: `image-${index + 1}.png`,
    kind: "blob" as const,
    blobKey,
    width: 1,
    height: 1,
    mime: "image/png",
  })));
  return JSON.stringify(project);
};

function setStoredProjectDoc(id: string, serialized: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("projects", "readwrite");
      const store = tx.objectStore("projects");
      const lookup = store.get(id);
      lookup.onerror = () => reject(lookup.error);
      lookup.onsuccess = () => store.put({ ...lookup.result, doc: serialized });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

function getAssetCount(): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("projects")) db.createObjectStore("projects", { keyPath: "id" });
      if (!db.objectStoreNames.contains("assets")) db.createObjectStore("assets", { keyPath: "key" });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      let count: IDBRequest<number>;
      try {
        count = db.transaction("assets", "readonly").objectStore("assets").count();
      } catch (error) {
        db.close();
        reject(error);
        return;
      }
      count.onerror = () => { db.close(); reject(count.error); };
      count.onsuccess = () => { db.close(); resolve(count.result); };
    };
  });
}

function deleteDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Database masih terbuka."));
  });
}

beforeEach(async () => { await deleteDatabase(); });
afterEach(() => { vi.restoreAllMocks(); });

describe("project archive persistence API", () => {
  it("validates new documents and upgrades an older stored schema on load", async () => {
    const malformed = JSON.parse(doc()) as Record<string, unknown>;
    (malformed.clips as Array<Record<string, unknown>>)[0]!.duration = 0;
    await expect(api.createProject({ id: "invalid", name: "Rusak", doc: JSON.stringify(malformed) })).rejects.toThrow(/duration/i);

    await api.createProject({ id: "legacy", name: "Lama", doc: doc() });
    const legacy = JSON.parse(doc()) as Record<string, unknown>;
    delete legacy.schemaVersion;
    await setStoredProjectDoc("legacy", JSON.stringify(legacy));

    const loaded = await api.getProject({ id: "legacy" });
    expect(JSON.parse(loaded.doc).schemaVersion).toBe(1);
    const stored = await new Promise<string>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const lookup = db.transaction("projects", "readonly").objectStore("projects").get("legacy");
        lookup.onerror = () => reject(lookup.error);
        lookup.onsuccess = () => { db.close(); resolve(lookup.result.doc); };
      };
    });
    expect(JSON.parse(stored).schemaVersion).toBe(1);
  });

  it("rejects blobs without a readable image header before persisting them", async () => {
    await expect(api.uploadAsset({
      name: "not-image.png",
      mimeType: "image/png",
      blob: new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
    })).rejects.toThrow(/header/i);
    expect(await getAssetCount()).toBe(0);
  });

  it("rejects empty and oversized asset blobs before persisting them", async () => {
    await expect(api.uploadAsset({
      name: "empty.png",
      mimeType: "image/png",
      blob: new Blob(),
    })).rejects.toThrow(/kosong/i);
    await expect(api.uploadAsset({
      name: "large.png",
      mimeType: "image/png",
      blob: new Blob([new Uint8Array(10 * 1024 * 1024 + 1)]),
    })).rejects.toThrow(/lebih dari 10 MB/i);
    expect(await getAssetCount()).toBe(0);
  });

  it("saves a cel image as a Blob and reloads its persisted exposure reference", async () => {
    await api.createProject({ id: "cel-project", name: "Cel", doc: doc() });
    const stored = await api.uploadAsset({ name: "cel.png", mimeType: "image/png", blob: new Blob([image], { type: "image/png" }) });
    const project = blankDoc(128, 128, 24, "Cel");
    const asset = { id: "cel-asset", name: "cel", kind: "blob" as const, blobKey: stored.blobKey, width: 1, height: 1, mime: "image/png" };
    const slot = {
      id: "cel-slot", name: "Cel", boneId: null, visible: true, locked: false, z: 0,
      x: 64, y: 64, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, pivotX: 0.5, pivotY: 0.5,
      attachment: { kind: "sequence" as const, loop: true, frames: [{ id: "cel-exposure", assetId: asset.id, duration: 2 }] },
    };
    project.assets.push(asset);
    project.slots.push(slot);
    await api.saveProject({ id: "cel-project", name: "Cel", doc: JSON.stringify(project) });

    const loaded = await api.getProject({ id: "cel-project" });
    const serialized = JSON.parse(loaded.doc) as typeof project;
    expect(serialized.slots[0]!.attachment.kind).toBe("sequence");
    if (serialized.slots[0]!.attachment.kind !== "sequence") throw new Error("Cel sequence tidak tersimpan.");
    expect(serialized.slots[0]!.attachment.frames[0]!.assetId).toBe("cel-asset");
    const response = await fetch(loaded.assetUrls[stored.blobKey]!);
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([...image]);
  });

  it("exports and imports exact bytes as a new project with remapped blob keys", async () => {
    await api.createProject({ id: "original-id", name: "Asli", doc: doc() });
    const stored = await api.uploadAsset({ name: "image.png", mimeType: "image/png", blob: new Blob([image], { type: "image/png" }) });
    const originalDoc = doc(stored.blobKey);
    await api.saveProject({ id: "original-id", name: "Asli", doc: originalDoc });

    const archive = await api.exportProjectArchive({ id: "original-id" });
    const imported = await api.importProjectArchive({ file: archive });
    expect(imported.id).not.toBe("original-id");
    expect(imported.name).toBe("Asli");
    const importedDoc = JSON.parse(imported.doc) as { assets: Array<{ blobKey: string }> };
    expect(importedDoc.assets[0]!.blobKey).not.toBe(stored.blobKey);
    expect((await api.listProjects({})).projects.map((project) => project.id)).toContain(imported.id);

    const loaded = await api.getProject({ id: imported.id });
    const assetResponse = await fetch(loaded.assetUrls[importedDoc.assets[0]!.blobKey]!);
    expect([...new Uint8Array(await assetResponse.arrayBuffer())]).toEqual([...image]);
  });

  it("retains an undo-only asset until history is discarded, then revokes its URL", async () => {
    await api.createProject({ id: "history-project", name: "Riwayat", doc: doc() });
    const stored = await api.uploadAsset({ name: "undo.png", mimeType: "image/png", blob: new Blob([image], { type: "image/png" }) });
    await api.saveProject({ id: "history-project", name: "Riwayat", doc: doc(stored.blobKey) });
    const revoke = vi.spyOn(URL, "revokeObjectURL");

    await api.saveProject({ id: "history-project", name: "Riwayat", doc: doc(), retainedBlobKeys: [stored.blobKey] });
    expect((await api.collectUnreferencedAssets({ blobKeys: [stored.blobKey], retainedBlobKeys: [stored.blobKey] })).deletedBlobKeys).toEqual([]);
    expect(revoke).not.toHaveBeenCalledWith(stored.url);
    expect((await fetch(stored.url)).ok).toBe(true);

    const cleanup = await api.collectUnreferencedAssets({ blobKeys: [stored.blobKey] });
    expect(cleanup.deletedBlobKeys).toEqual([stored.blobKey]);
    expect(revoke).toHaveBeenCalledWith(stored.url);
    expect(await getAssetCount()).toBe(0);
  });

  it("collects blobs dropped when the undo history reaches its limit", async () => {
    const stored = await api.uploadAsset({ name: "expired.png", mimeType: "image/png", blob: new Blob([image], { type: "image/png" }) });
    await api.createProject({ id: "history-limit", name: "Batas riwayat", doc: doc() });
    await api.saveProject({ id: "history-limit", name: "Batas riwayat", doc: doc(), retainedBlobKeys: [stored.blobKey] });
    const past = Array.from({ length: 60 }, () => doc());
    past[0] = doc(stored.blobKey);

    const dropped = recordHistorySnapshot(past, [], doc());
    const cleanup = await api.collectUnreferencedAssets({
      blobKeys: [...new Set(dropped.flatMap(blobKeysInSerializedDoc))],
      retainedBlobKeys: retainedBlobKeys(doc(), past, [], null),
    });

    expect(cleanup.deletedBlobKeys).toEqual([stored.blobKey]);
    expect(await getAssetCount()).toBe(0);
  });

  it("keeps a shared blob while another project still references it", async () => {
    const stored = await api.uploadAsset({ name: "shared.png", mimeType: "image/png", blob: new Blob([image], { type: "image/png" }) });
    await api.createProject({ id: "project-a", name: "A", doc: doc(stored.blobKey) });
    await api.createProject({ id: "project-b", name: "B", doc: doc(stored.blobKey) });

    await api.saveProject({ id: "project-a", name: "A", doc: doc() });
    expect((await api.collectUnreferencedAssets({ blobKeys: [stored.blobKey] })).deletedBlobKeys).toEqual([]);
    await api.deleteProject({ id: "project-b" });
    expect(await getAssetCount()).toBe(0);
  });

  it("serializes a concurrent save against orphan collection without dangling references", async () => {
    const stored = await api.uploadAsset({ name: "race.png", mimeType: "image/png", blob: new Blob([image], { type: "image/png" }) });
    await api.createProject({ id: "race-project", name: "Ras", doc: doc() });

    const [save, cleanup] = await Promise.allSettled([
      api.saveProject({ id: "race-project", name: "Ras", doc: doc(stored.blobKey) }),
      api.collectUnreferencedAssets({ blobKeys: [stored.blobKey] }),
    ]);
    const projects = await api.listProjects({});
    if (save.status === "fulfilled") {
      const saved = await api.getProject({ id: "race-project" });
      expect(JSON.parse(saved.doc).assets[0].blobKey).toBe(stored.blobKey);
      expect(cleanup.status).toBe("fulfilled");
      expect((await fetch(stored.url)).ok).toBe(true);
    } else {
      expect(cleanup.status).toBe("fulfilled");
      expect(JSON.parse((await api.getProject({ id: "race-project" })).doc).assets).toHaveLength(0);
      expect(projects.projects).toHaveLength(1);
    }
  });

  it("keeps the blob after project removal if the caller has undo history", async () => {
    const stored = await api.uploadAsset({ name: "removed.png", mimeType: "image/png", blob: new Blob([image], { type: "image/png" }) });
    await api.createProject({ id: "removed-project", name: "Hapus", doc: doc(stored.blobKey) });
    await api.deleteProject({ id: "removed-project", retainedBlobKeys: [stored.blobKey] });
    expect(await getAssetCount()).toBe(1);
    expect((await api.collectUnreferencedAssets({ blobKeys: [stored.blobKey] })).deletedBlobKeys).toEqual([stored.blobKey]);
    expect(await getAssetCount()).toBe(0);
  });

  it("aborts all writes when an asset write fails after the project add", async () => {
    await api.createProject({ id: "original-id", name: "Asli", doc: doc() });
    const stored = await api.uploadAsset({ name: "image-1.png", mimeType: "image/png", blob: new Blob([image], { type: "image/png" }) });
    const second = await api.uploadAsset({ name: "image-2.png", mimeType: "image/png", blob: new Blob([image], { type: "image/png" }) });
    await api.saveProject({ id: "original-id", name: "Asli", doc: doc(stored.blobKey, second.blobKey) });
    const archive = await api.exportProjectArchive({ id: "original-id" });
    const prototype = IDBObjectStore.prototype;
    const originalAdd = prototype.add;
    let assetAdds = 0;
    vi.spyOn(prototype, "add").mockImplementation(function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      if (this.name === "assets" && ++assetAdds === 2) throw new DOMException("Simulated storage failure", "QuotaExceededError");
      return originalAdd.call(this, value, key);
    });

    await expect(api.importProjectArchive({ file: archive })).rejects.toThrow(/Gagal mengimpor/i);
    const projects = await api.listProjects({});
    expect(projects.projects.map((project) => project.id)).toEqual(["original-id"]);
    expect(await getAssetCount()).toBe(2);
  });
});
