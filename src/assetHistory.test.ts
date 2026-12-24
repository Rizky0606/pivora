import { describe, expect, it } from "vitest";
import {
  blobKeysInSerializedDoc,
  pruneUnusedGeneratedCels,
  recordHistorySnapshot,
  retainedBlobKeys,
} from "./assetHistory";
import { blankDoc, type Asset, type Slot } from "./model";

const doc = (...blobKeys: string[]) => JSON.stringify({
  assets: blobKeys.map((blobKey, index) => ({ id: `asset-${index}`, blobKey })),
});

describe("asset-aware undo history", () => {
  it("drops only unreferenced generated cels, retaining fallback, inactive clip and sprite references", () => {
    const project = blankDoc(128, 128, 24, "Cel");
    const ids = ["base", "old-revision", "other-clip", "sprite", "swap", "source", "library"];
    project.assets = ids.map((id): Asset => ({
      id, name: id, kind: "blob", blobKey: id, width: 1, height: 1,
      ...(id !== "library" ? { generatedCel: true } : {}),
    }));
    const frame = (assetId: string) => ({ id: assetId, assetId, duration: 1 });
    const baseSlot = {
      name: "Layer", boneId: null, visible: true, locked: false,
      z: 0, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, pivotX: 0, pivotY: 0,
    };
    project.slots = [
      { ...baseSlot, id: "drawing", attachment: { kind: "sequence", loop: false, frames: [frame("base")] } },
      { ...baseSlot, id: "cut", attachment: { kind: "sprite", assetId: "sprite" } },
    ] satisfies Slot[];
    project.clips.push({
      ...project.clips[0]!, id: "inactive",
      sequenceOverrides: { drawing: [frame("other-clip")] },
      attachmentSwaps: { cut: [{ frame: 0, assetId: "swap" }] },
    });
    project.artworkSources = [{ id: "artwork", name: "Source", assetId: "source", x: 0, y: 0, scale: 1 }];

    pruneUnusedGeneratedCels(project);

    expect(project.assets.map(({ id }) => id)).toEqual(ids.filter((id) => id !== "old-revision"));
  });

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
