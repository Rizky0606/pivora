import { describe, expect, it } from "vitest";
import { boneFKWorldPoses } from "./animationEvaluator";
import { applyPresetAfterRigCompletion, PRESET_CLIPS } from "./animationPresets";
import { blankDoc, type BoneRole } from "./model";
import { parseProjectDoc } from "./projectValidation";

function rigFixture(lowerParent: string) {
  const doc = blankDoc(640, 480, 24, "Rig preset");
  const root = doc.bones[0]!;
  const addBone = (id: string, parentId: string, restY: number, role?: BoneRole) => {
    doc.bones.push({ id, name: id, parentId, restX: 5, restY, restRotation: 10, length: 24, presetRoles: role ? [role] : [] });
  };
  addBone("pinggul", root.id, -36, "pinggul");
  addBone("dada", root.id, -68, "dada");
  addBone("custom-upper", root.id, -55);
  addBone("upper-arm", root.id, -50, "lenganAtasKanan");
  addBone("lower-arm", lowerParent, 24, "lenganBawahKanan");
  const clip = doc.clips[0]!;
  clip.name = "Langkah lama";
  clip.duration = 8;
  clip.tracks.push({ boneId: "pinggul", keys: [
    { id: "hip-bend-0", frame: 0, x: 5, y: -36, rotation: 10, interp: "smooth" },
    { id: "hip-bend-4", frame: 4, x: 12, y: -24, rotation: 36, interp: "linear" },
  ] });
  clip.ikTracks = [{
    lowerBoneId: "lower-arm", upperBoneId: lowerParent,
    keys: [{ id: "reach", frame: 0, target: { x: 360, y: 220 }, pole: null, blend: 0.5, locked: false, interp: "linear" }],
  }];
  return { doc, clip };
}

const preset = PRESET_CLIPS[0]!;

describe("preset hierarchy completion with IK", () => {
  it("does not apply any changes when completion would break a constrained pair", () => {
    const { doc } = rigFixture("custom-upper");
    const before = JSON.stringify(doc);

    const result = applyPresetAfterRigCompletion(doc, preset);

    expect(result.clip).toBeNull();
    expect(result.message).toMatch(/Hapus constraint IK.*lower-arm.*Langkah lama/);
    expect(JSON.stringify(doc)).toBe(before);
  });

  it("repairs a chain ancestor without baking IK into the existing clip", () => {
    const { doc, clip } = rigFixture("upper-arm");
    const frames = Array.from({ length: clip.duration }, (_, frame) => boneFKWorldPoses(doc, clip, frame));

    const result = applyPresetAfterRigCompletion(doc, preset);

    expect(result.clip?.id).toBe(doc.activeClipId);
    expect(doc.bones.find((bone) => bone.id === "upper-arm")?.parentId).toBe("dada");
    expect(doc.bones.find((bone) => bone.id === "lower-arm")?.parentId).toBe("upper-arm");
    const existing = doc.clips[0]!;
    expect(existing.ikTracks).toEqual(clip.ikTracks);
    for (const [frame, before] of frames.entries()) {
      const after = boneFKWorldPoses(doc, existing, frame);
      for (const id of ["dada", "upper-arm", "lower-arm"]) {
        const pose = after.get(id)!;
        expect(pose.x).toBeCloseTo(before.get(id)!.x, 9);
        expect(pose.y).toBeCloseTo(before.get(id)!.y, 9);
        expect(pose.rotation).toBeCloseTo(before.get(id)!.rotation, 9);
      }
    }
    expect(parseProjectDoc(doc)).toEqual(doc);
  });
});
