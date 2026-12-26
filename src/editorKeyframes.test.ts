import { describe, expect, it } from "vitest";
import { blankDoc } from "./model";
import { ensureKey, ensureSlotTransformKey } from "./editorKeyframes";

describe("editor keyframe creation", () => {
  it("defaults new bone and slot transform keys to shortest rotation", () => {
    const doc = blankDoc(100, 100, 24, "Key defaults");
    const clip = doc.clips[0]!;
    const bone = doc.bones[0]!;
    const slot = {
      id: "slot",
      name: "Slot",
      boneId: null,
      visible: true,
      locked: false,
      z: 0,
      x: 10,
      y: 20,
      rotation: 30,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      pivotX: 0.5,
      pivotY: 0.5,
      attachment: { kind: "sprite" as const, assetId: "asset" },
    };
    doc.slots.push(slot);

    expect(ensureKey(doc, bone.id, 3).rotationMode).toBe("shortest");
    expect(ensureSlotTransformKey(doc, slot.id, 4).rotationMode).toBe("shortest");
    expect(clip.tracks[0]!.keys[0]!.rotationMode).toBe("shortest");
    expect(clip.slotTracks![0]!.keys[0]!.rotationMode).toBe("shortest");
  });

  it("does not rewrite rotation mode when reusing existing bone or slot keys", () => {
    const doc = blankDoc(100, 100, 24, "Existing key modes");
    const clip = doc.clips[0]!;
    const bone = doc.bones[0]!;
    const boneKey = { id: "bone-key", frame: 3, x: 1, y: 2, rotation: 3, interp: "smooth" as const, rotationMode: "continuous" as const };
    clip.tracks.push({ boneId: bone.id, keys: [boneKey] });
    const slot = {
      id: "slot",
      name: "Slot",
      boneId: null,
      visible: true,
      locked: false,
      z: 0,
      x: 10,
      y: 20,
      rotation: 30,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      pivotX: 0.5,
      pivotY: 0.5,
      attachment: { kind: "sprite" as const, assetId: "asset" },
    };
    doc.slots.push(slot);
    const slotKey = {
      id: "slot-key", frame: 4, x: 1, y: 2, rotation: 3, scaleX: 1, scaleY: 1, opacity: 1,
      interp: "smooth" as const,
    };
    clip.slotTracks = [{ slotId: slot.id, keys: [slotKey] }];

    expect(ensureKey(doc, bone.id, 3)).toBe(boneKey);
    expect(ensureKey(doc, bone.id, 3).rotationMode).toBe("continuous");
    expect(ensureSlotTransformKey(doc, slot.id, 4)).toBe(slotKey);
    expect(ensureSlotTransformKey(doc, slot.id, 4).rotationMode).toBeUndefined();
  });
});
