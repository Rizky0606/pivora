import { describe, expect, it } from "vitest";
import { blankDoc, boneLocalAt, boneWorldPoses, evaluate, type Keyframe } from "./model";

describe("bone pose evaluation", () => {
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
