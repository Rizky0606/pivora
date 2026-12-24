import { describe, expect, it } from "vitest";
import { evaluate } from "./animationEvaluator";
import { activeClip, blankDoc, type Asset, type Slot } from "./model";
import { importLibraryClips, planActorImport } from "./sceneCast";

function rig(prefix: string) {
  const source = blankDoc(200, 200, 24, "Panggung");
  const id = (name: string) => `${prefix}-${name}`;
  const makeAsset = (name: string): Asset => ({
    id: id(name), name, kind: "blob", blobKey: id(`file-${name}`), width: 16, height: 16, mime: "image/png",
  });
  const rest = { x: 9, y: 13, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1 };
  const slot = (name: string, z: number, boneId: string | null, attachment: Slot["attachment"]): Slot => ({
    ...rest, id: id(name), name, z, boneId, attachment, visible: true, locked: false, pivotX: 0.5, pivotY: 0.5,
  });
  source.assets = ["utuh", "mesh", "cel", "swap", "override", "tak-terpakai"].map(makeAsset);
  source.artworkSources = [{ id: id("art"), name: "Registrasi", assetId: id("utuh"), x: 12, y: 9, scale: 2 }];
  source.assets[1]!.slice = {
    sourceId: id("art"), kind: "kotak", rect: { x: 0, y: 0, width: 16, height: 16 }, canvasOffsetX: 0, canvasOffsetY: 0,
  };
  source.bones = [
    { id: id("root"), name: "Root", parentId: null, restX: 10, restY: 20, restRotation: 0, length: 10 },
    { id: id("lower"), name: "Lower", parentId: id("root"), restX: 5, restY: 0, restRotation: 0, length: 10 },
    { id: id("tip"), name: "Tip", parentId: id("lower"), restX: 10, restY: 0, restRotation: 0, length: 10 },
  ];
  source.slots = [
    slot("Cel", -3, null, { kind: "sequence", loop: true, frames: [{ id: id("exposure"), assetId: id("cel"), duration: 4 }] }),
    slot("Mesh", 8, id("lower"), {
      kind: "mesh", assetId: id("mesh"), triangles: [[0, 1, 2]],
      vertices: [
        { x: 0, y: 0, u: 0, v: 0, weights: [{ boneId: id("lower"), weight: 1 }] },
        { x: 1, y: 0, u: 1, v: 0, weights: [] },
        { x: 0, y: 1, u: 0, v: 1, weights: [] },
      ],
    }),
    slot("Statis", -3, null, { kind: "sprite", assetId: id("mesh") }),
  ];
  source.slots[1]!.sourceId = id("art");
  const clip = activeClip(source);
  clip.duration = 80;
  clip.loop = false;
  clip.tracks = [{ boneId: id("root"), keys: [{ id: id("bone-key"), frame: 0, x: 15, y: 24, rotation: 0, interp: "linear" }] }];
  clip.slotTracks = [{ slotId: id("Cel"), keys: [{ ...rest, x: 17, frame: 0, id: id("slot-key"), interp: "step" }] }];
  clip.meshTracks = [{ slotId: id("Mesh"), keys: [{ id: id("mesh-key"), frame: 0, interp: "linear", offsets: [{ x: 0.25, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }] }] }];
  clip.ikTracks = [{ upperBoneId: id("root"), lowerBoneId: id("lower"), keys: [
    { id: id("ik-key"), frame: 0, target: { x: 25, y: 32 }, pole: { x: 15, y: 39 }, interp: "linear", blend: 1, locked: false },
  ] }];
  clip.sequenceOverrides = { [id("Cel")]: [{ id: id("override-exposure"), assetId: id("override"), duration: 2, offsetX: 3 }] };
  clip.attachmentSwaps = { [id("Mesh")]: [{ frame: 79, assetId: id("swap") }] };
  clip.markers = [{ id: id("marker"), frame: 10, label: "Isyarat" }];
  return source;
}

const placement = { name: "Root", x: 30, y: -10, layer: "back" } as const;

describe("adding an archive actor", () => {
  it("re-IDs the whole rig, preserves ordering and track references, and translates evaluated artwork", () => {
    const source = rig("same");
    const destination = rig("same");
    activeClip(destination).duration = 20;
    activeClip(destination).attachmentSwaps = {};
    const snapshots = [JSON.stringify(destination), JSON.stringify(source)];
    const plan = planActorImport(destination, source, placement);
    expect(plan.actorName).toBe("Root (2)");
    const { doc } = plan;
    const clip = activeClip(doc);
    const [actor, root, lower, tip] = doc.bones.slice(destination.bones.length);
    expect(actor).toMatchObject({ parentId: null, restX: 30, restY: -10 });
    expect(root?.parentId).toBe(actor?.id);
    expect(lower?.parentId).toBe(root?.id);
    expect(tip?.parentId).toBe(lower?.id);
    const imported = doc.slots.slice(destination.slots.length);
    const [cel, staticSlot, mesh] = imported;
    expect(imported.map(({ name }) => name)).toEqual(["Cel", "Statis", "Mesh"]);
    expect(imported.every((slot) => slot.z < destination.slots[0]!.z)).toBe(true);
    expect(cel?.boneId).toBe(actor?.id);
    expect(staticSlot?.boneId).toBe(actor?.id);
    expect(mesh?.boneId).toBe(lower?.id);
    expect(mesh?.attachment).toMatchObject({ vertices: [{ weights: [{ boneId: lower?.id, weight: 1 }] }, {}, {}] });
    const assets = new Map(plan.importedAssets.map((asset) => [asset.name, asset]));
    expect([...assets.keys()].sort()).toEqual(["cel", "mesh", "override", "swap", "utuh"]);
    const registration = doc.artworkSources?.at(-1);
    expect(registration).toMatchObject({ x: 42, y: -1, assetId: assets.get("utuh")?.id, scale: 2 });
    expect(mesh?.sourceId).toBe(registration?.id);
    expect(assets.get("mesh")?.slice?.sourceId).toBe(registration?.id);
    expect(clip.duration).toBe(80);
    expect(clip.markers).toEqual(activeClip(destination).markers);
    expect(clip.tracks.at(-1)?.boneId).toBe(root?.id);
    expect(clip.tracks.at(-1)?.keys[0]?.id).not.toBe(activeClip(source).tracks[0]?.keys[0]?.id);
    expect(clip.slotTracks?.at(-1)?.slotId).toBe(cel?.id);
    expect(clip.meshTracks?.at(-1)?.slotId).toBe(mesh?.id);
    expect(clip.ikTracks?.at(-1)).toMatchObject({
      upperBoneId: root?.id, lowerBoneId: lower?.id, keys: [{ target: { x: 55, y: 22 }, pole: { x: 45, y: 29 } }],
    });
    expect(cel?.attachment).toMatchObject({ frames: [{ assetId: assets.get("cel")?.id, duration: 4 }] });
    expect(clip.sequenceOverrides?.[cel!.id]).toMatchObject([{ assetId: assets.get("override")?.id, duration: 2, offsetX: 3 }]);
    expect(clip.attachmentSwaps?.[mesh!.id]).toEqual([{ frame: 79, assetId: assets.get("swap")?.id }]);

    const originalPose = evaluate(source, 0);
    const importedPose = evaluate(doc, 0).filter((item) => imported.some((slot) => slot.id === item.slot.id));
    expect(importedPose.map((item) => item.slot.name)).toEqual(originalPose.map((item) => item.slot.name));
    importedPose.forEach((item, index) => {
      expect(item.x).toBeCloseTo(originalPose[index]!.x + 30);
      expect(item.y).toBeCloseTo(originalPose[index]!.y - 10);
    });
    expect([JSON.stringify(destination), JSON.stringify(source)]).toEqual(snapshots);
  });

  it("gives repeated cast imports distinct wrapper names and ID namespaces", () => {
    const source = rig("source");
    const initial = blankDoc(200, 200, 24, "Panggung");
    const actor = { ...placement, name: "Pemain", layer: "front" } as const;
    const first = planActorImport(initial, source, actor);
    const second = planActorImport(first.doc, source, actor);
    expect(second.actorName).toBe("Pemain (2)");
    expect(second.doc.bones.filter((bone) => bone.parentId === null).map((bone) => bone.name))
      .toEqual(["Root", "Pemain", "Pemain (2)"]);
    const oldSlots = new Set(first.doc.slots.map((slot) => slot.id));
    const added = second.doc.slots.filter((slot) => !oldSlots.has(slot.id));
    expect(added.map((slot) => slot.name)).toEqual(["Cel", "Statis", "Mesh"]);
    expect(added[0]!.z).toBeGreaterThan(first.doc.slots.at(-1)!.z);
    expect(new Set(activeClip(second.doc).tracks.map((track) => track.boneId)).size).toBe(2);
  });

  it("allows imports to the 960-frame limit and rejects different FPS", () => {
    const source = rig("source");
    const destination = rig("destination");
    activeClip(source).duration = 960;
    expect(activeClip(planActorImport(destination, source, placement).doc).duration).toBe(960);
    source.fps = 30;
    expect(() => planActorImport(destination, source, placement)).toThrow(/24 FPS, arsip 30 FPS/);
  });
});

describe("importing animation library clips", () => {
  it("maps an independent rig's tracks and artwork while appending a new clip", () => {
    const source = rig("source");
    const destination = rig("destination");
    destination.bones[0]!.restX += 40;
    destination.slots[0]!.x -= 4;
    const sourceClip = activeClip(source);
    const destinationClip = activeClip(destination);
    const result = importLibraryClips(destination, source, new Set([sourceClip.id]));
    const imported = result.clips.at(-1)!;
    expect(imported.id).not.toBe(sourceClip.id);
    expect(imported.name).toBe(`${destinationClip.name} (2)`);
    expect(result.activeClipId).toBe(destinationClip.id);
    expect(result.clips[0]).toEqual(destinationClip);
    expect(imported.markers[0]).toMatchObject({ frame: 10, label: "Isyarat" });
    expect(imported.tracks).toMatchObject([{ boneId: "destination-root", keys: [{ x: 55, y: 24 }] }]);
    expect(imported.slotTracks).toMatchObject([{ slotId: "destination-Cel", keys: [{ x: 13, y: 13 }] }]);
    expect(imported.meshTracks).toMatchObject([{ slotId: "destination-Mesh", keys: [{ offsets: [{ x: 0.25, y: 0 }, {}, {}] }] }]);
    expect(imported.ikTracks?.[0]).toMatchObject({ upperBoneId: "destination-root", lowerBoneId: "destination-lower",
      keys: [{ target: { x: 65, y: 32 }, pole: { x: 55, y: 39 } }],
    });
    expect(imported.sequenceOverrides?.["destination-Cel"]).toMatchObject([{ assetId: "destination-override", offsetX: 3 }]);
    expect(imported.attachmentSwaps?.["destination-Mesh"]).toEqual([{ frame: 79, assetId: "destination-swap" }]);
  });

  it("does not apply any clips if one selected clip cannot be mapped", () => {
    const source = rig("source");
    const destination = rig("destination");
    source.bones.push({ ...source.bones[0]!, id: "source-extra", name: "Ekstra" });
    source.clips.push({
      id: "source-incompatible", name: "Klip tidak cocok", duration: 1, loop: false, markers: [],
      tracks: [{ boneId: "source-extra", keys: [{ ...activeClip(source).tracks[0]!.keys[0]!, id: "extra-key" }] }],
    });
    const snapshot = JSON.stringify(destination);
    expect(() => importLibraryClips(destination, source, new Set(source.clips.map((clip) => clip.id))))
      .toThrow(/Klip tidak cocok.*Tulang “Ekstra” tidak ditemukan/);
    expect(JSON.stringify(destination)).toBe(snapshot);
  });

  it("rejects an animation whose swap image is absent rather than silently dropping the swap", () => {
    const source = rig("source");
    const destination = rig("destination");
    destination.assets.find((asset) => asset.id === "destination-swap")!.name = "gambar lain";
    expect(() => importLibraryClips(destination, source, new Set([source.activeClipId])))
      .toThrow(/Gambar “swap” tidak ditemukan/);
  });

  it("rejects ambiguous names, different hierarchies, and incompatible mesh layouts", () => {
    const source = rig("source");
    const selection = new Set([source.activeClipId]);
    const ambiguous = rig("ambiguous");
    ambiguous.bones[2]!.name = "Root";
    expect(() => importLibraryClips(ambiguous, source, selection)).toThrow(/Tulang “Root” tidak unik/);
    const hierarchy = rig("hierarchy");
    hierarchy.bones[1]!.parentId = null;
    expect(() => importLibraryClips(hierarchy, source, selection)).toThrow(/Hierarki tulang “Lower”/);
    const differentMesh = rig("differentMesh");
    const attachment = differentMesh.slots[1]!.attachment;
    if (attachment.kind !== "mesh") throw new Error("Fixture mesh hilang.");
    attachment.vertices[1]!.x = 0.9;
    expect(() => importLibraryClips(differentMesh, source, selection)).toThrow(/susunan vertex.*Mesh/i);
  });
});
