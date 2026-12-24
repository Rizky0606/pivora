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

export function blobKeysInSerializedDoc(serialized: string): string[] {
  try {
    const parsed = JSON.parse(serialized) as { assets?: unknown };
    if (!Array.isArray(parsed.assets)) return [];
    const keys: string[] = [];
    for (const asset of parsed.assets) {
      if (!asset || typeof asset !== "object") continue;
      const key = (asset as Record<string, unknown>).blobKey;
      if (typeof key === "string" && key) keys.push(key);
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
