import { describe, expect, it } from "vitest";
import { blankDoc, type Keyframe } from "./model";
import {
  boneLocalAt,
  boneWorldPoses,
  effectiveSequenceFrames,
  evaluate,
  sequenceAt,
  slotTransformAt,
} from "./animationEvaluator";

describe("bone pose evaluation", () => {
  it.each([
    [179, -179, 180],
    [350, 10, 360],
    [0, 720, 360],
    [0, 1080, 540],
  ])("interpolates rotation %s° to %s° along the intended path", (from, to, midpoint) => {
    const doc = blankDoc(100, 100, 24, "Rotation test");
    const clip = doc.clips[0]!;
    const root = doc.bones[0]!;
    clip.loop = false;
    clip.tracks = [{
      boneId: root.id,
      keys: [
        { id: "start", frame: 0, x: root.restX, y: root.restY, rotation: from, interp: "linear" },
        { id: "end", frame: 10, x: root.restX, y: root.restY, rotation: to, interp: "linear" },
      ],
    }];
    expect(boneLocalAt(doc, clip, root, 5).rotation).toBeCloseTo(midpoint);
  });

  it.each([
    ["shortest", 0],
    ["continuous", 360],
  ] as const)("applies explicit %s rotation mode to bone and slot key segments", (rotationMode, midpoint) => {
    const doc = blankDoc(100, 100, 24, "Explicit rotation mode test");
    const clip = doc.clips[0]!;
    const root = doc.bones[0]!;
    clip.loop = false;
    clip.tracks = [{
      boneId: root.id,
      keys: [
        { id: "bone-start", frame: 0, x: root.restX, y: root.restY, rotation: 0, interp: "linear", rotationMode },
        { id: "bone-end", frame: 10, x: root.restX, y: root.restY, rotation: 720, interp: "linear" },
      ],
    }];
    const slot = {
      id: "rotation-mode-slot",
      name: "Rotation mode slot",
      boneId: null,
      visible: true,
      locked: false,
      z: 0,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      pivotX: 0.5,
      pivotY: 0.5,
      attachment: { kind: "sprite" as const, assetId: "rotation-mode-asset" },
    };
    doc.slots.push(slot);
    clip.slotTracks = [{ slotId: slot.id, keys: [
      { id: "slot-start", frame: 0, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, interp: "linear", rotationMode },
      { id: "slot-end", frame: 10, x: 0, y: 0, rotation: 720, scaleX: 1, scaleY: 1, opacity: 1, interp: "linear" },
    ] }];

    expect(boneLocalAt(doc, clip, root, 5).rotation).toBeCloseTo(midpoint);
    expect(slotTransformAt(clip, slot, 5).rotation).toBeCloseTo(midpoint);
  });

  it("keeps missing rotation mode on the legacy multi-turn path", () => {
    const doc = blankDoc(100, 100, 24, "Legacy rotation mode test");
    const clip = doc.clips[0]!;
    const root = doc.bones[0]!;
    clip.loop = false;
    clip.tracks = [{ boneId: root.id, keys: [
      { id: "legacy-start", frame: 0, x: 0, y: 0, rotation: 0, interp: "linear" },
      { id: "legacy-end", frame: 10, x: 0, y: 0, rotation: 720, interp: "linear" },
    ] }];
    const slot = {
      id: "legacy-rotation-slot", name: "Legacy", boneId: null, visible: true, locked: false,
      z: 0, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, pivotX: 0.5, pivotY: 0.5,
      attachment: { kind: "sprite" as const, assetId: "legacy-rotation-asset" },
    };
    doc.slots.push(slot);
    clip.slotTracks = [{ slotId: slot.id, keys: [
      { id: "legacy-slot-start", frame: 0, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, interp: "linear" },
      { id: "legacy-slot-end", frame: 10, x: 0, y: 0, rotation: 720, scaleX: 1, scaleY: 1, opacity: 1, interp: "linear" },
    ] }];

    expect(boneLocalAt(doc, clip, root, 5).rotation).toBeCloseTo(360);
    expect(slotTransformAt(clip, slot, 5).rotation).toBeCloseTo(360);
  });

  it("uses shortest-angle interpolation for smooth bone and slot rotations", () => {
    const doc = blankDoc(100, 100, 24, "Smooth angle test");
    const clip = doc.clips[0]!;
    const root = doc.bones[0]!;
    clip.loop = false;
    clip.tracks = [{
      boneId: root.id,
      keys: [
        { id: "bone-before", frame: 0, x: root.restX, y: root.restY, rotation: 170, interp: "smooth" },
        { id: "bone-middle", frame: 10, x: root.restX, y: root.restY, rotation: -170, interp: "smooth" },
        { id: "bone-after", frame: 20, x: root.restX, y: root.restY, rotation: -150, interp: "smooth" },
      ],
    }];
    const slot = {
      id: "smooth-angle-slot",
      name: "Smooth angle slot",
      boneId: null,
      visible: true,
      locked: false,
      z: 0,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      pivotX: 0.5,
      pivotY: 0.5,
      attachment: { kind: "sprite" as const, assetId: "smooth-angle-asset" },
    };
    doc.slots.push(slot);
    clip.slotTracks = [{ slotId: slot.id, keys: [
      { id: "slot-before", frame: 0, x: 0, y: 0, rotation: 170, scaleX: 1, scaleY: 1, opacity: 1, interp: "smooth" },
      { id: "slot-middle", frame: 10, x: 0, y: 0, rotation: -170, scaleX: 1, scaleY: 1, opacity: 1, interp: "smooth" },
      { id: "slot-after", frame: 20, x: 0, y: 0, rotation: -150, scaleX: 1, scaleY: 1, opacity: 1, interp: "smooth" },
    ] }];

    for (const frame of [2, 5, 8]) {
      const boneRotation = boneLocalAt(doc, clip, root, frame).rotation;
      const slotRotation = slotTransformAt(clip, slot, frame).rotation;
      expect(boneRotation).toBeGreaterThan(170);
      expect(boneRotation).toBeLessThan(190);
      expect(slotRotation).toBeGreaterThan(170);
      expect(slotRotation).toBeLessThan(190);
    }
    expect(boneLocalAt(doc, clip, root, 5).rotation).toBeGreaterThan(170);
    expect(boneLocalAt(doc, clip, root, 5).rotation).toBeLessThan(190);
    expect(slotTransformAt(clip, slot, 5).rotation).toBeGreaterThan(170);
    expect(slotTransformAt(clip, slot, 5).rotation).toBeLessThan(190);
  });

  it("evaluates animated slot transforms and falls back to the static transform", () => {
    const doc = blankDoc(100, 100, 24, "Slot transform test");
    const clip = doc.clips[0]!;
    clip.loop = false;
    const slot = {
      id: "animated-slot",
      name: "Animated slot",
      boneId: null,
      visible: true,
      locked: false,
      z: 0,
      x: 10,
      y: 20,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      pivotX: 0.5,
      pivotY: 0.5,
      attachment: { kind: "sprite" as const, assetId: "animated-asset" },
    };
    doc.slots.push(slot);
    doc.assets.push({ id: "animated-asset", name: "Sprite", kind: "procedural", proceduralId: "test", width: 10, height: 10 });
    clip.slotTracks = [{ slotId: slot.id, keys: [
      { id: "start", frame: 0, x: 10, y: 20, rotation: 350, scaleX: 1, scaleY: 1, opacity: 1, interp: "linear" },
      { id: "end", frame: 10, x: 30, y: 40, rotation: 10, scaleX: 3, scaleY: 5, opacity: 0, interp: "linear" },
    ] }];

    expect(slotTransformAt(clip, slot, 5)).toEqual({
      x: 20, y: 30, rotation: 360, scaleX: 2, scaleY: 3, opacity: 0.5,
    });
    const [item] = evaluate(doc, 5);
    expect(item?.x).toBe(20);
    expect(item?.y).toBe(30);
    expect(item?.rotation).toBe(360);
    expect(item?.slot.scaleX).toBe(2);
    expect(item?.slot.scaleY).toBe(3);
    expect(item?.slot.opacity).toBe(0.5);
    expect(slotTransformAt(clip, slot, 11)).toEqual({
      x: 30, y: 40, rotation: 10, scaleX: 3, scaleY: 5, opacity: 0,
    });

    clip.slotTracks[0]!.keys = [
      { id: "only", frame: 4, x: 7, y: 8, rotation: 9, scaleX: 2, scaleY: 3, opacity: 0.4, interp: "step" },
    ];
    expect(slotTransformAt(clip, slot, 0)).toEqual({
      x: 7, y: 8, rotation: 9, scaleX: 2, scaleY: 3, opacity: 0.4,
    });

    clip.loop = true;
    clip.duration = 12;
    clip.slotTracks[0]!.keys = [
      { id: "loop-a", frame: 2, x: 20, y: 0, rotation: 350, scaleX: 1, scaleY: 1, opacity: 1, interp: "linear" },
      { id: "loop-b", frame: 8, x: 80, y: 0, rotation: 10, scaleX: 1, scaleY: 1, opacity: 1, interp: "linear" },
    ];
    expect(slotTransformAt(clip, slot, 0).x).toBeCloseTo(40);
    expect(slotTransformAt(clip, slot, 0).rotation).toBeCloseTo(-3.3333);

    delete clip.slotTracks;
    expect(slotTransformAt(clip, slot, 5)).toEqual({
      x: 10, y: 20, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1,
    });
  });

  it("resolves clip-specific cel exposures without changing the shared sequence", () => {
    const doc = blankDoc(100, 100, 24, "Cel overrides");
    const clip = doc.clips[0]!;
    const otherClip = { ...clip, id: "other-clip", name: "Other clip", sequenceOverrides: undefined };
    const assetIds = ["cel-a", "cel-b", "cel-c"];
    doc.assets.push(
      ...assetIds.map((id) => ({ id, name: id, kind: "procedural" as const, proceduralId: id, width: 1, height: 1 })),
    );
    const slot = {
      id: "cel-track", name: "Cel", boneId: null, visible: true, locked: false, z: 0,
      x: 50, y: 50, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, pivotX: 0.5, pivotY: 0.5,
      attachment: { kind: "sequence" as const, loop: true, frames: [
        { id: "shared-a", assetId: "cel-a", duration: 2 },
        { id: "shared-b", assetId: "cel-b", duration: 2 },
      ] },
    };
    doc.slots.push(slot);
    clip.sequenceOverrides = { [slot.id]: [
      { id: "clip-a", assetId: "cel-a", duration: 2 },
      { id: "clip-c", assetId: "cel-c", duration: 1 },
    ] };

    expect(effectiveSequenceFrames(clip, slot)?.map((frame) => frame.id)).toEqual(["clip-a", "clip-c"]);
    expect(effectiveSequenceFrames(otherClip, slot)?.map((frame) => frame.id)).toEqual(["shared-a", "shared-b"]);
    expect(sequenceAt(effectiveSequenceFrames(clip, slot)!, 2, slot.attachment.loop)).toMatchObject({
      index: 1, assetId: "cel-c", startFrame: 2, duration: 1,
    });
    expect(evaluate(doc, 2)[0]?.asset.id).toBe("cel-c");
  });

  it("uses the first duplicate track and sorts its unsorted keys for world and draw poses", () => {
    const doc = blankDoc(100, 100, 24, "Evaluator test");
    const clip = doc.clips[0]!;
    const root = doc.bones[0]!;
    root.restX = 0;
    root.restY = 0;
    const child = {
      id: "child",
      name: "Child",
      parentId: root.id,
      restX: 10,
      restY: 0,
      restRotation: 0,
      length: 10,
    };
    doc.bones.push(child);
    doc.assets.push({ id: "asset", name: "Asset", kind: "procedural", proceduralId: "test", width: 10, height: 10 });
    doc.slots.push({
      id: "slot",
      name: "Child sprite",
      boneId: child.id,
      visible: true,
      locked: false,
      z: 0,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      pivotX: 0.5,
      pivotY: 0.5,
      attachment: { kind: "sprite", assetId: "asset" },
    });

    const laterKey: Keyframe = { id: "later", frame: 10, x: 30, y: 0, rotation: 90, interp: "linear" };
    const earlierKey: Keyframe = { id: "earlier", frame: 0, x: 10, y: 0, rotation: 0, interp: "linear" };
    clip.tracks = [
      { boneId: root.id, keys: [laterKey, earlierKey] },
      { boneId: root.id, keys: [{ ...laterKey, id: "duplicate", x: 900, rotation: 180 }] },
    ];

    const local = boneLocalAt(doc, clip, root, 5);
    expect(local).toEqual({ x: 20, y: 0, rotation: 45 });

    const poses = boneWorldPoses(doc, clip, 5);
    expect(poses.get(root.id)).toEqual({ x: 20, y: 0, rotation: 45 });
    expect(poses.get(child.id)?.x).toBeCloseTo(20 + Math.SQRT1_2 * 10);
    expect(poses.get(child.id)?.y).toBeCloseTo(Math.SQRT1_2 * 10);

    const [item] = evaluate(doc, 5);
    expect(item?.asset.id).toBe("asset");
    expect(item?.x).toBeCloseTo(20 + Math.SQRT1_2 * 10);
    expect(item?.y).toBeCloseTo(Math.SQRT1_2 * 10);
    expect(item?.rotation).toBe(45);
  });
});
