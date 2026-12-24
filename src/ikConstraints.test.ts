import { describe, expect, it } from "vitest";
import { boneFKWorldPoses, boneWorldPoses, evaluate, sampleIKTarget } from "./animationEvaluator";
import { ensureIKTargetKey, resolveTwoBoneIKChain } from "./inverseKinematics";
import { blankDoc, type IKConstraintTrack, type IKTargetKeyframe } from "./model";

function framedRig() {
  const doc = blankDoc(100, 100, 24, "IK tracks");
  const clip = doc.clips[0]!;
  clip.duration = 12;
  clip.loop = false;
  doc.bones = [
    { id: "hand", name: "Hand", parentId: "lower", restX: 0, restY: 10, restRotation: 0, length: 5 },
    { id: "lower", name: "Lower", parentId: "upper", restX: 0, restY: 10, restRotation: 0, length: 10 },
    { id: "upper", name: "Upper", parentId: "root", restX: 0, restY: 0, restRotation: 0, length: 10 },
    { id: "root", name: "Root", parentId: null, restX: 0, restY: 0, restRotation: 0, length: 10 },
  ];
  const track: IKConstraintTrack = { upperBoneId: "upper", lowerBoneId: "lower", keys: [ikKey(0)] };
  clip.ikTracks = [track];
  return { doc, clip, track };
}

function ikKey(frame: number, overrides: Partial<IKTargetKeyframe> = {}): IKTargetKeyframe {
  return {
    id: `ik-${frame}`, frame, target: { x: 10, y: 10 }, pole: null,
    blend: 1, locked: false, interp: "linear", ...overrides,
  };
}

describe("keyframed IK targets", () => {
  it("samples unsorted keys, wraps the tail, and releases lock at the next exact key", () => {
    const { clip, track } = framedRig();
    clip.loop = true;
    const lock = ikKey(8, { target: { x: 14, y: 15 }, pole: { x: 0, y: 20 }, blend: 0.25, locked: true });
    const first = ikKey(2, { blend: 0, pole: { x: 0, y: 10 } });
    track.keys = [lock, first, ikKey(6, { target: { x: 18, y: 14 }, pole: { x: 4, y: 14 }, blend: 0.8 })];
    expect(sampleIKTarget(track, clip, 3)).toEqual({ target: { x: 12, y: 11 }, pole: { x: 1, y: 11 }, blend: 0.2, locked: false });
    for (const frame of [8, 11, 0, -1, 13]) {
      expect(sampleIKTarget(track, clip, frame)).toEqual({ target: lock.target, pole: lock.pole, blend: 1, locked: true });
    }
    expect(sampleIKTarget(track, clip, 14)).toEqual({ target: first.target, pole: first.pole, blend: 0, locked: false });
    expect(track.keys.map((key) => key.frame)).toEqual([8, 2, 6]);

    const inserted = ensureIKTargetKey(track, clip, 0);
    expect(track.keys.map((key) => key.frame)).toEqual([0, 2, 6, 8]);
    expect(inserted.id).not.toBe(lock.id);
    expect(inserted.locked).toBe(true);
    expect(inserted.blend).toBe(1);
    expect(inserted.target).toEqual(lock.target);
    expect(inserted.pole).toEqual(lock.pole);
    inserted.target.x += 1;
    inserted.pole!.y -= 1;
    expect(lock.target.x).toBe(14);
    expect(lock.pole!.y).toBe(20);
    expect(ensureIKTargetKey(track, clip, 0)).toBe(inserted);
  });

  it("interpolates the unlocked loop seam and switches a nullable pole at its key", () => {
    const { clip, track } = framedRig();
    clip.loop = true;
    track.keys = [ikKey(2, { pole: { x: 10, y: 20 } }), ikKey(8, { target: { x: 16, y: 16 }, blend: 0.25 })];
    expect(sampleIKTarget(track, clip, 0)).toEqual({ target: { x: 12, y: 12 }, pole: null, blend: 0.75, locked: false });
    expect(sampleIKTarget(track, clip, 2).pole).toEqual({ x: 10, y: 20 });
    expect(sampleIKTarget(track, clip, 7).pole).toEqual({ x: 10, y: 20 });
  });

  it.each([
    ["linear", 4], ["easeInOut", 2.5], ["smooth", 2.5], ["step", 0],
  ] as const)("samples %s outgoing interpolation", (interp, x) => {
    const { clip, track } = framedRig();
    track.keys = [ikKey(0, { interp, target: { x: 0, y: 0 } }), ikKey(4, { target: { x: 16, y: 32 } })];
    expect(sampleIKTarget(track, clip, 1).target).toEqual({ x, y: x * 2 });
    expect(sampleIKTarget(track, clip, 4).target).toEqual({ x: 16, y: 32 });
  });
});

describe("world pose IK evaluation", () => {
  it("preserves exact FK at zero blend and blends joint rotations at fractional frames", () => {
    const { doc, clip, track } = framedRig();
    track.keys = [ikKey(0, { blend: 0 }), ikKey(5)];
    expect(boneWorldPoses(doc, clip, 0)).toEqual(boneFKWorldPoses(doc, clip, 0));
    const halfway = boneWorldPoses(doc, clip, 2.5);
    expect(halfway.get("lower")!.rotation).toBeCloseTo(-45);
    expect(halfway.get("hand")!.x).toBeCloseTo(Math.sqrt(50));
    expect(halfway.get("hand")!.y).toBeCloseTo(10 + Math.sqrt(50));
    const full = boneWorldPoses(doc, clip, 5);
    expect(full.get("hand")!.x).toBeCloseTo(10);
    expect(full.get("hand")!.y).toBeCloseTo(10);
    expect(boneFKWorldPoses(doc, clip, 5).get("hand")).toEqual({ x: 0, y: 20, rotation: 0 });

    doc.bones.find((bone) => bone.id === "lower")!.restY = 0;
    expect(boneWorldPoses(doc, clip, 5)).toEqual(boneFKWorldPoses(doc, clip, 5));
  });

  it("plants the tip in document space over parent motion and clamps unreachable locked targets", () => {
    const { doc, clip, track } = framedRig();
    track.keys = [ikKey(0, { blend: 0, locked: true }), ikKey(6, { blend: 0 })];
    clip.tracks = [{ boneId: "root", keys: [
      { id: "s", frame: 0, x: 0, y: 0, rotation: 0, interp: "linear" },
      { id: "e", frame: 5, x: 30, y: 0, rotation: 25, interp: "linear" },
    ] }];
    const planted = boneWorldPoses(doc, clip, 1).get("hand")!;
    expect(planted.x).toBeCloseTo(10);
    expect(planted.y).toBeCloseTo(10);
    const stretched = boneWorldPoses(doc, clip, 5).get("hand")!;
    expect(stretched.x).toBeCloseTo(30 - 40 / Math.sqrt(5));
    expect(stretched.y).toBeCloseTo(20 / Math.sqrt(5));
    expect(boneWorldPoses(doc, clip, 6)).toEqual(boneFKWorldPoses(doc, clip, 6));
  });

  it("solves ancestor chains before nested chains and uses the same positions for scene slots", () => {
    const { doc, clip, track } = framedRig();
    const tip = { id: "tip", name: "Tip", parentId: "forearm", restX: 0, restY: 10, restRotation: 0, length: 3 };
    const forearm = { id: "forearm", name: "Forearm", parentId: "hand", restX: 0, restY: 10, restRotation: 0, length: 10 };
    doc.bones.unshift(tip, forearm);
    clip.ikTracks = [{ upperBoneId: "hand", lowerBoneId: "forearm", keys: [ikKey(0, { target: { x: 10, y: 25 } })] }, track];
    doc.flipX = true;
    doc.assets.push({ id: "cel", name: "Cel", kind: "procedural", proceduralId: "test", width: 10, height: 10 });
    doc.slots.push({
      id: "slot", name: "Slot", boneId: "tip", visible: true, locked: false, z: 0,
      x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, pivotX: 0.5, pivotY: 0.5,
      attachment: { kind: "sprite", assetId: "cel" },
    });
    const poses = boneWorldPoses(doc, clip, 2);
    expect(poses.get("hand")!.x).toBeCloseTo(10);
    expect(poses.get("hand")!.y).toBeCloseTo(10);
    const [item] = evaluate(doc, 2);
    expect(item!.x).toBeCloseTo(10);
    expect(item!.y).toBeCloseTo(25);
    expect(item!.rotation).toBeCloseTo(poses.get("tip")!.rotation);
    const shown = resolveTwoBoneIKChain(doc, clip, 2, "forearm", poses)!;
    expect(shown.tip.x).toBeCloseTo(item!.x);
    expect(shown.tip.y).toBeCloseTo(item!.y);
  });
});
