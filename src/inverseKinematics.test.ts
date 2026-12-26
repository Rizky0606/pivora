import { describe, expect, it } from "vitest";
import { blankDoc, type Bone } from "./model";
import { boneWorldPoses } from "./animationEvaluator";
import { applyTwoBoneIKPose, resolveTwoBoneIKChain } from "./inverseKinematics";
import { solveTwoBoneIK } from "./twoBoneSolver";

describe("two-bone inverse kinematics", () => {
  it("solves reachable targets and keeps the elbow on its current side", () => {
    const solution = solveTwoBoneIK({
      root: { x: 0, y: 0, rotation: 0 },
      parentRotation: 0,
      childOffset: { x: 0, y: 10 },
      childLength: 10,
      currentElbow: { x: 0, y: 10 },
      target: { x: 10, y: 10 },
    });
    expect(solution).not.toBeNull();
    expect(solution!.elbow.x).toBeCloseTo(0);
    expect(solution!.elbow.y).toBeCloseTo(10);
    expect(solution!.end.x).toBeCloseTo(10);
    expect(solution!.end.y).toBeCloseTo(10);
    expect(solution!.upperRotation).toBeCloseTo(0);
    expect(solution!.lowerRotation).toBeCloseTo(-90);
    const oppositeBranch = solveTwoBoneIK({
      root: { x: 0, y: 0, rotation: 0 },
      parentRotation: 0,
      childOffset: { x: 0, y: 10 },
      childLength: 10,
      currentElbow: { x: 10, y: 0 },
      target: { x: 10, y: 10 },
    });
    expect(oppositeBranch!.elbow.x).toBeCloseTo(10);
    expect(oppositeBranch!.elbow.y).toBeCloseTo(0);
  });

  it("uses a pole to choose the opposite bend and falls back to FK for a collinear pole", () => {
    const input = {
      root: { x: 0, y: 0, rotation: 0 },
      parentRotation: 0,
      childOffset: { x: 0, y: 10 },
      childLength: 10,
      currentElbow: { x: 0, y: 10 },
      target: { x: 10, y: 10 },
    };
    const switched = solveTwoBoneIK({ ...input, pole: { x: 20, y: 0 } })!;
    expect(switched.elbow.x).toBeCloseTo(10);
    expect(switched.elbow.y).toBeCloseTo(0);
    expect(switched.end.x).toBeCloseTo(10);
    expect(switched.end.y).toBeCloseTo(10);

    const collinear = solveTwoBoneIK({ ...input, pole: { x: 20, y: 20 } })!;
    expect(collinear.elbow.x).toBeCloseTo(0);
    expect(collinear.elbow.y).toBeCloseTo(10);
  });

  it("re-aims a chain with a limited bend using the actual remaining reach", () => {
    const solution = solveTwoBoneIK({
      root: { x: 0, y: 0, rotation: 0 },
      parentRotation: 0,
      childOffset: { x: 0, y: 10 },
      childLength: 10,
      currentElbow: { x: 0, y: 10 },
      target: { x: 10, y: 10 },
      lowerLimit: { restRotation: 0, min: -30, max: 5 },
    })!;
    expect(solution.lowerRotation).toBeCloseTo(-30);
    expect(solution.end.x).toBeCloseTo(solution.end.y);
    expect(Math.hypot(solution.end.x, solution.end.y)).toBeCloseTo(20 * Math.cos(Math.PI / 12));
  });

  it("clamps both local rotations relative to rest and returns their actual joints", () => {
    const solution = solveTwoBoneIK({
      root: { x: 4, y: 6, rotation: 50 },
      parentRotation: 30,
      childOffset: { x: 6, y: 8 },
      childLength: 10,
      currentElbow: { x: 2, y: 16 },
      target: { x: 100, y: 6 },
      upperLimit: { restRotation: 20, min: 10, max: 10 },
      lowerLimit: { restRotation: -15, min: 25, max: 25 },
    })!;
    expect(solution.upperRotation).toBe(30);
    expect(solution.lowerRotation).toBe(10);
    expect(solution.elbow.x).toBeCloseTo(7 - 4 * Math.sqrt(3));
    expect(solution.elbow.y).toBeCloseTo(10 + 3 * Math.sqrt(3));
    expect(solution.end.x).toBeCloseTo(solution.elbow.x - 10 * Math.sin(70 * Math.PI / 180));
    expect(solution.end.y).toBeCloseTo(solution.elbow.y + 10 * Math.cos(70 * Math.PI / 180));
  });

  it("clamps targets outside the chain reach and rejects zero-length chains", () => {
    const solution = solveTwoBoneIK({
      root: { x: 0, y: 0, rotation: 0 },
      parentRotation: 0,
      childOffset: { x: 0, y: 10 },
      childLength: 10,
      currentElbow: { x: 0, y: 10 },
      target: { x: 100, y: 0 },
    });
    expect(solution).not.toBeNull();
    expect(Math.hypot(solution!.end.x, solution!.end.y)).toBeCloseTo(20);
    const folded = solveTwoBoneIK({
      root: { x: 0, y: 0, rotation: 0 },
      parentRotation: 0,
      childOffset: { x: 0, y: 5 },
      childLength: 10,
      currentElbow: { x: 0, y: 5 },
      target: { x: 0, y: 0 },
    });
    expect(folded).not.toBeNull();
    expect(Math.hypot(folded!.end.x, folded!.end.y)).toBeCloseTo(5);
    expect(solveTwoBoneIK({
      root: { x: 0, y: 0, rotation: 0 },
      parentRotation: 0,
      childOffset: { x: 0, y: 0 },
      childLength: 10,
      currentElbow: { x: 0, y: 0 },
      target: { x: 4, y: 0 },
    })).toBeNull();
    expect(solveTwoBoneIK({
      root: { x: 0, y: 0, rotation: 0 },
      parentRotation: 0,
      childOffset: { x: 0, y: 10 },
      childLength: 0,
      currentElbow: { x: 0, y: 10 },
      target: { x: 4, y: 0 },
    })).toBeNull();
    expect(solveTwoBoneIK({
      root: { x: 0, y: 0, rotation: 0 },
      parentRotation: 0,
      childOffset: { x: 0, y: 10 },
      childLength: 10,
      currentElbow: { x: 0, y: 10 },
      target: { x: Number.NaN, y: 0 },
    })).toBeNull();
  });

  it("resolves a selected lower bone and writes only the active-frame pair of pose keys", () => {
    const doc = blankDoc(100, 100, 24, "IK test");
    const clip = doc.clips[0]!;
    clip.duration = 12;
    clip.loop = false;
    const root = doc.bones[0]!;
    root.id = "root";
    root.restX = 40;
    root.restY = 40;
    root.restRotation = 30;
    const upper: Bone = {
      id: "upper", name: "Upper", parentId: root.id,
      restX: 0, restY: 0, restRotation: 0, length: 10,
    };
    const lower: Bone = {
      id: "lower", name: "Lower", parentId: upper.id,
      restX: 0, restY: 10, restRotation: 0, length: 10,
    };
    doc.bones.push(upper, lower);

    const chain = resolveTwoBoneIKChain(doc, clip, 3, lower.id);
    expect(chain).not.toBeNull();
    const updated = applyTwoBoneIKPose(doc, clip.id, 3, lower.id, { x: 50, y: 50 });
    expect(updated).not.toBeNull();
    expect(clip.tracks).toHaveLength(0);
    const updatedClip = updated!.clips.find((candidate) => candidate.id === clip.id)!;
    expect(updatedClip.tracks.every((track) => track.keys[0]!.rotationMode === "shortest")).toBe(true);
    updatedClip.tracks[0]!.keys[0]!.rotationMode = "continuous";
    updatedClip.tracks[1]!.keys[0]!.rotationMode = "continuous";
    const updatedExisting = applyTwoBoneIKPose(updated!, clip.id, 3, lower.id, { x: 49, y: 52 });
    const existingModes = updatedExisting!.clips.find((candidate) => candidate.id === clip.id)!.tracks.map((track) => track.keys[0]!.rotationMode);
    expect(existingModes).toEqual(["continuous", "continuous"]);
    const stableIds = applyTwoBoneIKPose(doc, clip.id, 3, lower.id, { x: 49, y: 52 }, {
      upper: "stable-upper-key",
      lower: "stable-lower-key",
    });
    const stableTracks = stableIds!.clips.find((candidate) => candidate.id === clip.id)!.tracks;
    expect(stableTracks.flatMap((track) => track.keys.map((key) => key.id))).toContain("stable-upper-key");
    expect(stableTracks.flatMap((track) => track.keys.map((key) => key.id))).toContain("stable-lower-key");
    expect(new Set(updatedClip.tracks.map((track) => track.boneId))).toEqual(new Set([upper.id, lower.id]));
    expect(updatedClip.tracks.every((track) => track.keys.length === 1 && track.keys[0]!.frame === 3)).toBe(true);

    const poses = boneWorldPoses(updated!, updatedClip, 3);
    const end = poses.get(lower.id)!;
    const lowerPose = updated!.bones.find((bone) => bone.id === lower.id)!;
    const endOffset = { x: -Math.sin(end.rotation * Math.PI / 180) * lowerPose.length, y: Math.cos(end.rotation * Math.PI / 180) * lowerPose.length };
    expect(Math.hypot(end.x + endOffset.x - 50, end.y + endOffset.y - 50)).toBeLessThan(1e-5);
    expect(applyTwoBoneIKPose(doc, clip.id, 12, lower.id, { x: 40, y: 40 })).toBeNull();
  });
});
