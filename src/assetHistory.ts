import type { ProjectDoc } from "./model";

export const UNDO_HISTORY_LIMIT = 60;

/** Add one undo snapshot, discarding the redo branch and oldest overflow. */
export function recordHistorySnapshot(
  past: string[],
  future: string[],
  snapshot: string,
): string[] {
  const discarded = future.splice(0);
  past.push(snapshot);
  if (past.length > UNDO_HISTORY_LIMIT) {
    const oldest = past.shift();
    if (oldest !== undefined) discarded.push(oldest);
  }
  return discarded;
}

/** Work on an editor draft; snapshots and other projects retain their own blobs. */
export function pruneUnusedGeneratedCels(doc: ProjectDoc): void {
  if (!doc.assets.some((asset) => asset.generatedCel)) return;

  const used = new Set<string>();
  if (doc.backgroundLayer) used.add(doc.backgroundLayer.assetId);
  for (const source of doc.artworkSources ?? []) used.add(source.assetId);
  for (const { attachment } of doc.slots) {
    if (attachment.kind === "sequence") {
      for (const frame of attachment.frames) used.add(frame.assetId);
    } else used.add(attachment.assetId);
  }
  for (const clip of doc.clips) {
    for (const frames of Object.values(clip.sequenceOverrides ?? {})) {
      for (const frame of frames) used.add(frame.assetId);
    }
    for (const swaps of Object.values(clip.attachmentSwaps ?? {})) {
      for (const swap of swaps) used.add(swap.assetId);
    }
  }
  doc.assets = doc.assets.filter((asset) => !asset.generatedCel || used.has(asset.id));
}

export function blobKeysInSerializedDoc(serialized: string): string[] {
  try {
    const parsed = JSON.parse(serialized) as { assets?: unknown; audioAssets?: unknown };
    const keys: string[] = [];
    for (const group of [parsed.assets, parsed.audioAssets]) {
      if (!Array.isArray(group)) continue;
      for (const asset of group) {
        if (!asset || typeof asset !== "object") continue;
        const key = (asset as Record<string, unknown>).blobKey;
        if (typeof key === "string" && key) keys.push(key);
      }
    }
    return keys;
  } catch {
    return [];
  }
}

export function retainedBlobKeys(
  current: string | null,
  past: readonly string[],
  future: readonly string[],
  gesture: string | null,
): string[] {
  const keys = new Set<string>();
  for (const serialized of [current, ...past, ...future, gesture]) {
    if (serialized) {
      for (const key of blobKeysInSerializedDoc(serialized)) keys.add(key);
    }
  }
  return [...keys];
}
