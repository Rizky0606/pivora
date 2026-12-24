import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import { blobKeysInSerializedDoc, recordHistorySnapshot, retainedBlobKeys } from "./assetHistory";

const DB_NAME = "pivora";
const image = new Uint8Array([17, 33, 55, 89, 144]);
const doc = (...blobKeys: string[]) => JSON.stringify({
  name: "Arsip tes",
  width: 128,
  height: 128,
  fps: 24,
  assets: blobKeys.map((blobKey, index) => ({ id: `asset-${index + 1}`, name: `image-${index + 1}.png`, kind: "blob", blobKey, width: 1, height: 1, mime: "image/png" })),
  bones: [],
  slots: [],
  clips: [],
});

function getAssetCount(): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const count = db.transaction("assets", "readonly").objectStore("assets").count();
      count.onerror = () => reject(count.error);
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
  it("exports and imports exact bytes as a new project with remapped blob keys", async () => {
    await api.createProject({ id: "original-id", name: "Asli", doc: doc() });
    const stored = await api.uploadAsset({ name: "image.png", mimeType: "image/png", dataBase64: btoa(String.fromCharCode(...image)) });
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
    const stored = await api.uploadAsset({ name: "undo.png", mimeType: "image/png", dataBase64: btoa(String.fromCharCode(...image)) });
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
    const stored = await api.uploadAsset({ name: "expired.png", mimeType: "image/png", dataBase64: btoa(String.fromCharCode(...image)) });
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
    const stored = await api.uploadAsset({ name: "shared.png", mimeType: "image/png", dataBase64: btoa(String.fromCharCode(...image)) });
    await api.createProject({ id: "project-a", name: "A", doc: doc(stored.blobKey) });
    await api.createProject({ id: "project-b", name: "B", doc: doc(stored.blobKey) });

    await api.saveProject({ id: "project-a", name: "A", doc: doc() });
    expect((await api.collectUnreferencedAssets({ blobKeys: [stored.blobKey] })).deletedBlobKeys).toEqual([]);
    await api.deleteProject({ id: "project-b" });
    expect(await getAssetCount()).toBe(0);
  });

  it("serializes a concurrent save against orphan collection without dangling references", async () => {
    const stored = await api.uploadAsset({ name: "race.png", mimeType: "image/png", dataBase64: btoa(String.fromCharCode(...image)) });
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
    const stored = await api.uploadAsset({ name: "removed.png", mimeType: "image/png", dataBase64: btoa(String.fromCharCode(...image)) });
    await api.createProject({ id: "removed-project", name: "Hapus", doc: doc(stored.blobKey) });
    await api.deleteProject({ id: "removed-project", retainedBlobKeys: [stored.blobKey] });
    expect(await getAssetCount()).toBe(1);
    expect((await api.collectUnreferencedAssets({ blobKeys: [stored.blobKey] })).deletedBlobKeys).toEqual([stored.blobKey]);
    expect(await getAssetCount()).toBe(0);
  });

  it("aborts all writes when an asset write fails after the project add", async () => {
    await api.createProject({ id: "original-id", name: "Asli", doc: doc() });
    const stored = await api.uploadAsset({ name: "image-1.png", mimeType: "image/png", dataBase64: btoa(String.fromCharCode(...image)) });
    const second = await api.uploadAsset({ name: "image-2.png", mimeType: "image/png", dataBase64: btoa(String.fromCharCode(...image)) });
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
