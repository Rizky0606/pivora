import { describe, expect, it } from "vitest";
import { boneFKWorldPoses, boneWorldPoses, restBoneWorldPoses, slotWorld, type WorldPose } from "./animationEvaluator";
import { blankDoc, type Bone, type Keyframe, type MeshAttachment, type ProjectDoc } from "./model";
import { parseProjectDoc } from "./projectValidation";
import {
  deleteBonePreservingMotion,
  reparentBonePreservingMotion,
} from "./riggingOperations";

function fixture(): { doc: ProjectDoc; ids: Record<string, string> } {
  const doc = blankDoc(320, 240, 24, "Rig operations");
  const clip = doc.clips[0]!;
  clip.duration = 8;
  clip.loop = true;
  const root = doc.bones[0]!;
  root.id = "root";
  root.restX = 100;
  root.restY = 90;
  root.restRotation = 15;
  const bones: Bone[] = [
    { id: "left", name: "Left", parentId: root.id, restX: -12, restY: 4, restRotation: -8, length: 20 },
    { id: "right", name: "Right", parentId: root.id, restX: 16, restY: 3, restRotation: 10, length: 20 },
    { id: "hand", name: "Hand", parentId: "left", restX: 8, restY: 18, restRotation: 4, length: 10 },
    { id: "finger", name: "Finger", parentId: "hand", restX: 2, restY: 7, restRotation: 2, length: 5 },
    { id: "loose", name: "Loose root", parentId: null, restX: 40, restY: 30, restRotation: -12, length: 8 },
    { id: "loose-child", name: "Loose child", parentId: "loose", restX: 5, restY: 8, restRotation: 3, length: 6 },
  ];
  doc.bones.push(...bones);
  const key = (id: string, frame: number, x: number, y: number, rotation: number, interp: Keyframe["interp"] = "smooth"): Keyframe => ({
    id,
    frame,
    x,
    y,
    rotation,
    interp,
  });
  clip.tracks = [
    { boneId: root.id, keys: [key("root-0", 0, 100, 90, 15), key("root-4", 4, 111, 83, 70), key("root-7", 7, 97, 96, -25)] },
    { boneId: "left", keys: [key("left-1", 1, -15, 5, -38), key("left-5", 5, -5, 11, 42)] },
    { boneId: "right", keys: [key("right-0", 0, 16, 3, 10), key("right-3", 3, 23, -2, 55, "easeInOut")] },
    { boneId: "hand", keys: [key("hand-2", 2, 8, 18, -30), key("hand-6", 6, 12, 20, 80)] },
  ];
  doc.clips.push({
    id: "nonloop",
    name: "Non-looping",
    duration: 5,
    loop: false,
    markers: [],
    tracks: [
      { boneId: root.id, keys: [key("root-static-0", 0, 100, 90, 15), key("root-static-4", 4, 120, 95, 32)] },
      { boneId: "left", keys: [key("left-static-0", 0, -12, 4, -8), key("left-static-4", 4, -10, 7, 18)] },
      { boneId: "hand", keys: [key("hand-static-0", 0, 8, 18, 4), key("hand-static-4", 4, 9, 17, 24)] },
    ],
  });
  doc.slots.push({
    id: "hand-slot",
    name: "Hand artwork",
    boneId: "hand",
    visible: true,
    locked: false,
    z: 0,
    x: 3,
    y: -2,
    rotation: 12,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    pivotX: 0.5,
    pivotY: 0.5,
    attachment: { kind: "sprite", assetId: "test-asset" },
  });
  return { doc, ids: { root: root.id, left: "left", right: "right", hand: "hand", finger: "finger" } };
}

function expectPoseEqual(actual: WorldPose | undefined, expected: WorldPose | undefined): void {
  expect(actual).toBeDefined();
  expect(expected).toBeDefined();
  expect(actual!.x).toBeCloseTo(expected!.x, 9);
  expect(actual!.y).toBeCloseTo(expected!.y, 9);
  expect(actual!.rotation).toBeCloseTo(expected!.rotation, 9);
}

function expectAllFramePosesPreserved(before: ProjectDoc, after: ProjectDoc): void {
  for (const beforeClip of before.clips) {
    const afterClip = after.clips.find((clip) => clip.id === beforeClip.id)!;
    for (let frame = 0; frame < beforeClip.duration; frame += 1) {
      const beforePoses = boneWorldPoses(before, beforeClip, frame);
      const afterPoses = boneWorldPoses(after, afterClip, frame);
      for (const bone of before.bones) expectPoseEqual(afterPoses.get(bone.id), beforePoses.get(bone.id));
      for (const slot of before.slots) {
        expectPoseEqual(slotWorld(after.slots.find((candidate) => candidate.id === slot.id)!, afterPoses), slotWorld(slot, beforePoses));
      }
    }
  }
  const beforeRest = restBoneWorldPoses(before);
  const afterRest = restBoneWorldPoses(after);
  for (const bone of before.bones) expectPoseEqual(afterRest.get(bone.id), beforeRest.get(bone.id));
  for (const slot of before.slots) {
    expectPoseEqual(slotWorld(after.slots.find((candidate) => candidate.id === slot.id)!, afterRest), slotWorld(slot, beforeRest));
  }
}

describe("preserving rig hierarchy operations", () => {
  const reparentCases: [string, string, string | null][] = [
    ["root to child", "loose", "left"],
    ["child to root", "hand", "root"],
    ["branch to sibling", "hand", "right"],
  ];
  it.each(reparentCases)("preserves all integer poses for %s reparenting", (_label, boneId, parentId) => {
    const { doc } = fixture();
    const original = JSON.stringify(doc);
    const result = reparentBonePreservingMotion(doc, boneId, parentId);
    expect(JSON.stringify(doc)).toBe(original);
    expectAllFramePosesPreserved(doc, result);
    expect(result.bones.find((bone) => bone.id === boneId)?.parentId).toBe(parentId);
    for (const clip of result.clips) {
      const track = clip.tracks.find((candidate) => candidate.boneId === boneId)!;
      expect(track.keys.map((key) => key.frame)).toEqual(Array.from({ length: clip.duration }, (_, frame) => frame));
      expect(new Set(track.keys.map((key) => key.frame)).size).toBe(clip.duration);
      expect(track.keys.every((key) => key.interp === "linear")).toBe(true);
    }
  });

  it("preserves a direct slot's rest and animated transforms with a deletion anchor", () => {
    const { doc } = fixture();
    const original = JSON.stringify(doc);
    const beforeSlotRest = slotWorld(doc.slots[0]!, restBoneWorldPoses(doc));
    const beforeFrames = doc.clips.map((clip) =>
      Array.from({ length: clip.duration }, (_, frame) => slotWorld(doc.slots[0]!, boneWorldPoses(doc, clip, frame))),
    );
    const { doc: result, replacementBoneId } = deleteBonePreservingMotion(doc, "hand");
    expect(JSON.stringify(doc)).toBe(original);
    expect(replacementBoneId).toBeDefined();
    expect(result.bones.some((bone) => bone.id === "hand")).toBe(false);
    expect(result.clips[0]!.tracks.some((track) => track.boneId === "hand")).toBe(false);
    expect(result.slots[0]!.boneId).toBe(replacementBoneId);
    const anchor = result.bones.find((bone) => bone.id === replacementBoneId)!;
    expect(anchor.name).toContain("slot anchor");
    expect(anchor.length).toBe(0);
    expectPoseEqual(slotWorld(result.slots[0]!, restBoneWorldPoses(result)), beforeSlotRest);
    expectPoseEqual(restBoneWorldPoses(result).get("finger"), restBoneWorldPoses(doc).get("finger"));
    for (const [clipIndex, clip] of doc.clips.entries()) {
      for (let frame = 0; frame < clip.duration; frame += 1) {
        const after = slotWorld(result.slots[0]!, boneWorldPoses(result, result.clips[clipIndex]!, frame));
        expectPoseEqual(after, beforeFrames[clipIndex]![frame]);
        expectPoseEqual(
          boneWorldPoses(result, result.clips[clipIndex]!, frame).get("finger"),
          boneWorldPoses(doc, clip, frame).get("finger"),
        );
      }
    }
  });

  it.each([null, "right"])("retains motion of mesh weights independently of slot owner %s", (ownerId) => {
    const { doc } = fixture();
    const slot = doc.slots[0]!;
    slot.boneId = ownerId;
    const attachment: MeshAttachment = {
      kind: "mesh",
      assetId: "hand-slot-anchor",
      triangles: [[0, 1, 2]],
      vertices: [
        { x: 0, y: 0, u: 0, v: 0, weights: [{ boneId: "hand", weight: 0.6 }, { boneId: "left", weight: 0.2 }] },
        { x: 1, y: 0, u: 1, v: 0, weights: [{ boneId: "hand", weight: 1 }] },
        { x: 0, y: 1, u: 0, v: 1, weights: [] },
      ],
    };
    slot.attachment = attachment;
    doc.assets.push({ id: attachment.assetId, name: "Test image", kind: "procedural", proceduralId: "torso", width: 16, height: 16 });
    const clip = doc.clips[0]!;
    clip.meshTracks = [{ slotId: slot.id, keys: [{
      id: `key-finger-${clip.id}-0`, frame: 0, interp: "linear",
      offsets: [{ x: 0, y: 0 }, { x: 0.25, y: 0 }, { x: 0, y: -0.25 }],
    }] }];

    const { doc: result, replacementBoneId } = deleteBonePreservingMotion(doc, "hand");

    expect(result.slots[0]!.boneId).toBe(ownerId);
    const remapped = result.slots[0]!.attachment;
    if (remapped.kind !== "mesh" || !replacementBoneId) throw new Error("Expected a skinned mesh and an anchor");
    expect(remapped.vertices.map((vertex) => vertex.weights)).toEqual([
      [{ boneId: replacementBoneId, weight: 0.6 }, { boneId: "left", weight: 0.2 }],
      [{ boneId: replacementBoneId, weight: 1 }],
      [],
    ]);
    expect(attachment.vertices[0]!.weights[0]!.boneId).toBe("hand");
    expectPoseEqual(restBoneWorldPoses(result).get(replacementBoneId), restBoneWorldPoses(doc).get("hand"));
    for (const [i, clip] of doc.clips.entries()) {
      for (let frame = 0; frame < clip.duration; frame += 0.5) {
        expectPoseEqual(
          boneWorldPoses(result, result.clips[i]!, frame).get(replacementBoneId),
          boneWorldPoses(doc, clip, frame).get("hand"),
        );
      }
    }
    expect(result.clips[0]!.meshTracks).toEqual(clip.meshTracks);
    expect(parseProjectDoc(result)).toEqual(result);
  });

  it("deletes a bone without making an anchor when no slot is attached", () => {
    const { doc } = fixture();
    doc.slots[0]!.boneId = "finger";
    const { doc: result, replacementBoneId } = deleteBonePreservingMotion(doc, "hand");
    expect(replacementBoneId).toBeUndefined();
    expect(result.bones.some((bone) => bone.id === "hand")).toBe(false);
    expect(result.slots[0]!.boneId).toBe("finger");
    const beforeRest = restBoneWorldPoses(doc);
    const afterRest = restBoneWorldPoses(result);
    for (const bone of doc.bones.filter((candidate) => candidate.id !== "hand")) {
      expectPoseEqual(afterRest.get(bone.id), beforeRest.get(bone.id));
    }
    for (let frame = 0; frame < doc.clips[0]!.duration; frame += 1) {
      for (const bone of doc.bones.filter((candidate) => candidate.id !== "hand")) {
        expectPoseEqual(
          boneWorldPoses(result, result.clips[0]!, frame).get(bone.id),
          boneWorldPoses(doc, doc.clips[0]!, frame).get(bone.id),
        );
      }
    }
  });

  it("preserves every surviving world pose when deleting the animated root", () => {
    const { doc } = fixture();
    const { doc: result, replacementBoneId } = deleteBonePreservingMotion(doc, "root");
    expect(replacementBoneId).toBeUndefined();
    expect(result.bones.some((bone) => bone.id === "root")).toBe(false);

    const beforeRest = restBoneWorldPoses(doc);
    const afterRest = restBoneWorldPoses(result);
    for (const bone of result.bones) expectPoseEqual(afterRest.get(bone.id), beforeRest.get(bone.id));
    for (const slot of doc.slots) {
      expectPoseEqual(
        slotWorld(result.slots.find((candidate) => candidate.id === slot.id)!, afterRest),
        slotWorld(slot, beforeRest),
      );
    }

    for (const clip of doc.clips) {
      const resultClip = result.clips.find((candidate) => candidate.id === clip.id)!;
      for (let frame = 0; frame < clip.duration; frame += 1) {
        const before = boneFKWorldPoses(doc, clip, frame);
        const after = boneFKWorldPoses(result, resultClip, frame);
        for (const bone of result.bones) expectPoseEqual(after.get(bone.id), before.get(bone.id));
        for (const slot of doc.slots) {
          expectPoseEqual(
            slotWorld(result.slots.find((candidate) => candidate.id === slot.id)!, after),
            slotWorld(slot, before),
          );
        }
      }
    }
  });

  it("blocks deleting either constrained bone or moving the lower bone in any clip", () => {
    const { doc } = fixture();
    const clip = doc.clips[1]!;
    clip.ikTracks = [{
      upperBoneId: "left", lowerBoneId: "hand",
      keys: [{ id: "ik-target", frame: 0, target: { x: 100, y: 110 }, pole: null, locked: true, blend: 1, interp: "linear" }],
    }];
    const original = JSON.stringify(doc);
    for (const boneId of ["left", "hand"]) {
      expect(() => deleteBonePreservingMotion(doc, boneId)).toThrow(/Hapus constraint IK.*"Non-looping"/);
    }
    expect(() => reparentBonePreservingMotion(doc, "hand", null)).toThrow(/Hapus constraint IK.*mengganti induknya/);
    expect(reparentBonePreservingMotion(doc, "hand", "left")).toEqual(doc);
    expect(JSON.stringify(doc)).toBe(original);
  });

  it.each([
    ["reparenting the upper bone", (doc: ProjectDoc) => reparentBonePreservingMotion(doc, "left", "right")],
    ["deleting the chain's parent", (doc: ProjectDoc) => deleteBonePreservingMotion(doc, "root").doc],
  ] as const)("preserves raw FK and the IK track when %s", (_label, update) => {
    const { doc } = fixture();
    doc.assets.push({ id: "test-asset", name: "Test", kind: "procedural", proceduralId: "torso", width: 16, height: 16 });
    const clip = doc.clips[0]!;
    clip.ikTracks = [{
      upperBoneId: "left", lowerBoneId: "hand",
      keys: [{
        id: `key-left-${clip.id}-0`, frame: 0, target: { x: 64, y: 94 }, pole: { x: 85, y: 60 },
        blend: 0.5, locked: false, interp: "smooth",
      }],
    }];
    expect(boneWorldPoses(doc, clip, 0).get("left")!.rotation)
      .not.toBeCloseTo(boneFKWorldPoses(doc, clip, 0).get("left")!.rotation, 4);

    const result = update(doc);
    const resultClip = result.clips[0]!;
    expect(resultClip.ikTracks).toEqual(clip.ikTracks);
    expect(parseProjectDoc(result)).toEqual(result);
    for (let frame = 0; frame < clip.duration; frame += 1) {
      const before = boneFKWorldPoses(doc, clip, frame);
      const after = boneFKWorldPoses(result, resultClip, frame);
      for (const bone of result.bones) expectPoseEqual(after.get(bone.id), before.get(bone.id));
    }
  });

  it("rejects unknown bones, cycles, and over-limit clips without changing input", () => {
    const { doc } = fixture();
    const original = JSON.stringify(doc);
    expect(() => reparentBonePreservingMotion(doc, "missing", "root")).toThrow(/Unknown target bone/);
    expect(() => deleteBonePreservingMotion(doc, "missing")).toThrow(/Unknown target bone/);
    expect(() => reparentBonePreservingMotion(doc, "root", "finger")).toThrow(/cycle/i);
    expect(() => reparentBonePreservingMotion(doc, "left", "missing-parent")).toThrow(/Unknown new parent bone/);
    doc.clips[0]!.duration = 1201;
    const unsafe = JSON.stringify(doc);
    expect(() => reparentBonePreservingMotion(doc, "left", "right")).toThrow(/1200-frame/);
    expect(() => deleteBonePreservingMotion(doc, "hand")).toThrow(/1200-frame/);
    expect(JSON.stringify(doc)).toBe(unsafe);
    expect(original).not.toBe(unsafe);
  });
});
