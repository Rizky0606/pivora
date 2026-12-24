import { describe, expect, it } from "vitest";
import {
  blobKeysInSerializedDoc,
  recordHistorySnapshot,
  retainedBlobKeys,
} from "./assetHistory";

const doc = (...blobKeys: string[]) => JSON.stringify({
  assets: blobKeys.map((blobKey, index) => ({ id: `asset-${index}`, blobKey })),
});

describe("asset-aware undo history", () => {
  it("keeps keys in undo and redo snapshots and reports dropped redo/overflow snapshots", () => {
    const past = Array.from({ length: 60 }, (_, i) => doc(`old-${i}`));
    const future = [doc("redo-only")];

    const dropped = recordHistorySnapshot(past, future, doc("current-before-edit"));

    expect(past).toHaveLength(60);
    expect(blobKeysInSerializedDoc(past[0]!)).toEqual(["old-1"]);
    expect(dropped).toContain(doc("redo-only"));
    expect(dropped).toContain(doc("old-0"));
    expect(retainedBlobKeys(doc("now"), past, future, doc("gesture"))).toEqual(
      expect.arrayContaining(["now", "old-1", "old-59", "current-before-edit", "gesture"]),
    );
  });
});
