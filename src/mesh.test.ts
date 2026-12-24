import { describe, expect, it } from "vitest";
import { evaluate, meshOffsetsAt, meshWorldBasis, type WorldPose } from "./animationEvaluator";
import { createGridMesh, ensureMeshKey, meshPointDelta, setMeshWeight } from "./mesh";
import { activeClip, blankDoc, MAX_MESH_TRIANGLES, MAX_MESH_VERTICES, type Asset, type MeshAttachment, type Slot } from "./model";

const asset: Asset = { id: "image", name: "Image", kind: "blob", width: 100, height: 50 };

function meshSlot(): Slot & { attachment: MeshAttachment } {
  return {
    id: "mesh", name: "Mesh", boneId: "owner", visible: true, locked: false, z: 0,
    x: 3, y: 4, rotation: 0, scaleX: 1, scaleY: 2, opacity: 0.5, pivotX: 0.5, pivotY: 0.25,
    attachment: createGridMesh(asset.id, 1, 1),
  };
}

describe("grid meshes", () => {
  it("creates normalized UVs, shared grid corners and positive triangle winding", () => {
    const mesh = createGridMesh(asset.id, 2, 1);
    expect(mesh.vertices.map(({ x, y, u, v }) => [x, y, u, v])).toEqual([
      [0, 0, 0, 0], [0.5, 0, 0.5, 0], [1, 0, 1, 0],
      [0, 1, 0, 1], [0.5, 1, 0.5, 1], [1, 1, 1, 1],
    ]);
    expect(mesh.triangles).toEqual([[0, 1, 4], [0, 4, 3], [1, 2, 5], [1, 5, 4]]);
    const max = createGridMesh(asset.id, 1_000, 1_000);
    expect(max.vertices).toHaveLength(MAX_MESH_VERTICES);
    expect(max.triangles).toHaveLength(MAX_MESH_TRIANGLES);
    expect(createGridMesh(asset.id, 0, -1).vertices).toHaveLength(4);
  });

  it("keeps unused weight on the slot and scales other weights only when necessary", () => {
    const vertex = meshSlot().attachment.vertices[0]!;
    setMeshWeight(vertex, "a", 0.4);
    setMeshWeight(vertex, "b", 0.2);
    expect(vertex.weights.map(({ weight }) => weight)).toEqual([0.4, 0.2]);
    setMeshWeight(vertex, "c", 0.7);
    expect(vertex.weights[0]!.weight).toBeCloseTo(0.2);
    expect(vertex.weights[1]!.weight).toBeCloseTo(0.1);
    expect(vertex.weights[2]!.weight).toBe(0.7);
    setMeshWeight(vertex, "d", 0.03);
    setMeshWeight(vertex, "e", 0.02);
    expect(vertex.weights.map(({ boneId }) => boneId)).toEqual(["a", "b", "c", "e"]);
    setMeshWeight(vertex, "b", 0);
    expect(vertex.weights.map(({ boneId }) => boneId)).toEqual(["a", "c", "e"]);
    setMeshWeight(vertex, "e", 3);
    expect(vertex.weights).toEqual([{ boneId: "e", weight: 1 }]);
  });

  it("samples unsorted deformation keys across the loop and copies the sampled pose into an inserted key", () => {
    const clip = activeClip(blankDoc(640, 480, 24, "Mesh"));
    clip.duration = 12;
    clip.loop = true;
    const slot = meshSlot();
    expect(meshOffsetsAt(clip, slot.id, 5)).toBeUndefined();
    const last = ensureMeshKey(clip, slot, 8);
    const first = ensureMeshKey(clip, slot, 2);
    const keys = clip.meshTracks![0]!.keys;
    expect(keys).toEqual([first, last]);
    expect(first.offsets[0]).toEqual({ x: 0, y: 0 });
    last.offsets[0] = { x: 6, y: -6 };
    keys.reverse();
    expect(meshOffsetsAt(clip, slot.id, 11)?.[0]).toEqual({ x: 3, y: -3 });
    expect(meshOffsetsAt(clip, slot.id, -1)?.[0]).toEqual({ x: 3, y: -3 });
    expect(meshOffsetsAt(clip, slot.id, 1)?.[0]).toEqual({ x: 1, y: -1 });
    expect(keys).toEqual([last, first]);
    last.interp = "step";
    expect(meshOffsetsAt(clip, slot.id, 1)).toBe(last.offsets);
    const middle = ensureMeshKey(clip, slot, 5);
    expect(middle.offsets[0]).toEqual({ x: 3, y: -3 });
    expect(ensureMeshKey(clip, slot, 5)).toBe(middle);
    expect(keys).toEqual([first, middle, last]);
    const later = ensureMeshKey(clip, slot, 11);
    later.offsets[0]!.x = 0;
    expect(last.offsets[0]!.x).toBe(6);
    clip.loop = false;
    expect(meshOffsetsAt(clip, slot.id, 0)).toBe(first.offsets);
    expect(meshOffsetsAt(clip, slot.id, 12)).toBe(later.offsets);
  });

  it("blends inverse-rest deltas and follows the animated owner for the residual", () => {
    const slot = meshSlot();
    const vertex = slot.attachment.vertices[0]!;
    setMeshWeight(vertex, "other", 0.5);
    setMeshWeight(vertex, "third", 0.25);
    const rest = new Map<string, WorldPose>([
      ["owner", { x: 10, y: 20, rotation: 90 }],
      ["other", { x: 30, y: 40, rotation: 20 }],
      ["third", { x: 5, y: 6, rotation: -15 }],
    ]);
    const posed = new Map<string, WorldPose>([
      ["owner", { x: 100, y: 20, rotation: 90 }],
      ["other", { x: 32, y: 40, rotation: 110 }],
      ["third", { x: 5, y: 14, rotation: -15 }],
    ]);
    const bound = meshWorldBasis(slot, asset, vertex, rest, rest);
    expect(bound.x).toBeCloseTo(31);
    expect(bound.y).toBeCloseTo(-27);
    const basis = meshWorldBasis(slot, asset, vertex, posed, rest);
    // At the slot pivot the three current placements are (49,16), (6,31), (96,23).
    expect(basis.x + basis.xx * 0.5 + basis.yx * 0.25).toBeCloseTo(50);
    expect(basis.y + basis.xy * 0.5 + basis.yy * 0.25).toBeCloseTo(21.5);
    expect(basis.xx).toBeCloseTo(-50);
    expect(basis.xy).toBeCloseTo(50);
    expect(basis.yx).toBeCloseTo(-50);
    expect(basis.yy).toBeCloseTo(-50);
    const delta = meshPointDelta(basis, -15, 5);
    expect(delta?.x).toBeCloseTo(0.2);
    expect(delta?.y).toBeCloseTo(0.1);
    expect(meshPointDelta({ x: 0, y: 0, xx: 1, xy: 2, yx: -2, yy: -4 }, 3, 7)).toBeNull();
  });

  it("rejects inversion when opposing skinning rotations cancel", () => {
    const slot = meshSlot();
    const vertex = slot.attachment.vertices[0]!;
    setMeshWeight(vertex, "other", 0.5);
    const rest = new Map([["other", { x: 0, y: 0, rotation: 0 }]]);
    const posed = new Map([["other", { x: 0, y: 0, rotation: 180 }]]);
    expect(meshPointDelta(meshWorldBasis(slot, asset, vertex, posed, rest), 5, 2)).toBeNull();
  });

  it("evaluates deformed positions before mirroring using slot keys and the swapped image dimensions", () => {
    const doc = blankDoc(640, 480, 24, "Mesh");
    doc.flipX = true;
    doc.assets.push(asset, { ...asset, id: "swap", width: 200 });
    const slot = meshSlot();
    doc.slots.push(slot);
    doc.bones.push({ id: "owner", name: "Owner", parentId: null, restX: 10, restY: 20, restRotation: 0, length: 30 });
    const clip = activeClip(doc);
    clip.tracks = [{ boneId: "owner", keys: [{ id: "pose", frame: 2, x: 50, y: 60, rotation: 0, interp: "linear" }] }];
    clip.attachmentSwaps = { [slot.id]: [{ frame: 2, assetId: "swap" }] };
    clip.slotTracks = [{ slotId: slot.id, keys: [{ id: "slot-pose", frame: 2, x: 12, y: 5, rotation: 0, scaleX: 1, scaleY: 2, opacity: 0.5, interp: "linear" }] }];
    setMeshWeight(slot.attachment.vertices[0]!, "owner", 0.5);
    ensureMeshKey(clip, slot, 2).offsets[0] = { x: 0.25, y: -0.25 };
    const [item] = evaluate(doc, 2);
    expect(item?.asset.id).toBe("swap");
    expect(item?.mesh?.[0]).toEqual({ x: 12, y: 15 });
    expect(item?.mesh?.[3]).toEqual({ x: 162, y: 140 });
  });
});
