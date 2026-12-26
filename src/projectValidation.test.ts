import { describe, expect, it } from "vitest";
import {
  MAX_EXPOSURE_OFFSET,
  MAX_IK_COORD,
  MAX_MESH_INFLUENCES,
  MAX_MESH_TRIANGLES,
  MAX_MESH_VERTICES,
  MESH_COORD_LIMIT,
  blankDoc,
  type Bone,
  type Clip,
  type IKConstraintTrack,
  type MeshAttachment,
  type MeshTrack,
  type ProjectDoc,
} from "./model";
import { sampleDoc, sideSampleDoc } from "./sampleProjects";
import { migrateProjectDoc, parseProjectDoc } from "./projectValidation";
import legacyProjectV0 from "./fixtures/legacy-project-v0.json";

function blank(): ProjectDoc {
  return blankDoc(640, 480, 24, "Karakter");
}

function validRichDoc(): ProjectDoc {
  const doc = blank();
  doc.assets.push(
    { id: "sprite-a", name: "Gambar A", kind: "procedural", proceduralId: "torso", width: 10, height: 20 },
    { id: "sprite-b", name: "Gambar B", kind: "blob", blobKey: "blob-b", width: 16, height: 12, mime: "image/png" },
    { id: "source-art", name: "Artwork", kind: "blob", blobKey: "blob-source", width: 100, height: 120, mime: "image/png" },
    {
      id: "slice-art", name: "Part", kind: "blob", blobKey: "blob-part", width: 12, height: 15, mime: "image/png",
      slice: { sourceId: "source-1", kind: "polygon", rect: { x: 2, y: 3, width: 12, height: 15 }, polygon: [{ x: 2, y: 3 }, { x: 14, y: 3 }, { x: 8, y: 18 }], canvasOffsetX: 0, canvasOffsetY: 0 },
    },
  );
  doc.artworkSources = [{ id: "source-1", assetId: "source-art", name: "Artwork", x: 12, y: 24, scale: 1 }];
  doc.slots.push(
    {
      id: "slot-sprite", name: "Prop", boneId: doc.bones[0]!.id, visible: true, locked: false, z: 0,
      x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, pivotX: 0.5, pivotY: 0.5,
      attachment: { kind: "sprite", assetId: "sprite-a" },
    },
    {
      id: "slot-sequence", name: "Sequence", boneId: null, visible: true, locked: false, z: 1,
      x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 0.8, pivotX: 0.5, pivotY: 0.5,
      sourceId: "source-1", partRole: "lainnya",
      attachment: { kind: "sequence", loop: false, frames: [
        { id: "exposure-a", assetId: "sprite-b", duration: 2 },
        { id: "exposure-b", assetId: "slice-art", duration: 3 },
      ] },
    },
  );
  const clip = doc.clips[0]!;
  clip.tracks.push({ boneId: doc.bones[0]!.id, keys: [
    { id: "key-a", frame: 0, x: 0, y: 0, rotation: 0, interp: "smooth" },
    { id: "key-b", frame: 12, x: 4, y: -3, rotation: 20, interp: "easeInOut" },
  ] });
  clip.markers.push({ id: "marker-a", frame: 6, label: "Beat" });
  clip.sequenceOverrides = { "slot-sequence": [{ id: "override-a", assetId: "sprite-a", duration: 4 }] };
  clip.attachmentSwaps = { "slot-sprite": [{ frame: 8, assetId: "sprite-b" }] };
  clip.slotTracks = [{ slotId: "slot-sprite", keys: [
    { id: "slot-key-a", frame: 0, x: 1, y: 2, rotation: 3, scaleX: 1, scaleY: 1, opacity: 1, interp: "smooth" },
    { id: "slot-key-b", frame: 12, x: 4, y: 5, rotation: 6, scaleX: 1.2, scaleY: 0.8, opacity: 0.5, interp: "linear" },
  ] }];
  return doc;
}

interface MeshFixture {
  doc: ProjectDoc;
  mesh: MeshAttachment;
  track: MeshTrack;
}

function validMeshDoc(): MeshFixture {
  const doc = validRichDoc();
  const mesh: MeshAttachment = {
    kind: "mesh",
    assetId: "sprite-a",
    vertices: [
      { x: -0.125, y: 0, u: 0, v: 0, weights: [{ boneId: doc.bones[0]!.id, weight: 0.75 }] },
      { x: 1, y: 0, u: 1, v: 0, weights: [] },
      { x: 1, y: 1, u: 1, v: 1, weights: [] },
      { x: 0, y: 1, u: 0, v: 1, weights: [] },
    ],
    triangles: [[0, 1, 2], [0, 2, 3]],
  };
  const track: MeshTrack = {
    slotId: "slot-sprite",
    keys: [
      { id: "mesh-key-a", frame: 2, interp: "smooth", offsets: mesh.vertices.map(() => ({ x: 0, y: 0 })) },
      { id: "mesh-key-b", frame: 16, interp: "linear", offsets: mesh.vertices.map(() => ({ x: 0.125, y: -0.25 })) },
    ],
  };
  doc.slots[0]!.attachment = mesh;
  doc.clips[0]!.meshTracks = [track];
  return { doc, mesh, track };
}

const invalidMeshes: [string, (fixture: MeshFixture) => void, RegExp][] = [
  ["texture reference", ({ mesh }) => { mesh.assetId = "missing"; }, /attachment\.assetId.*tidak ditemukan/],
  ["UV range", ({ mesh }) => { mesh.vertices[0]!.u = 1.01; }, /vertices\[0\]\.u.*rentang/],
  ["finite UVs", ({ mesh }) => { mesh.vertices[0]!.v = NaN; }, /vertices\[0\]\.v.*finite/],
  ["coordinate range", ({ mesh }) => { mesh.vertices[0]!.x = -MESH_COORD_LIMIT - 1; }, /vertices\[0\]\.x.*rentang/],
  ["vertex limit", ({ mesh }) => { mesh.vertices = Array(MAX_MESH_VERTICES + 1).fill(mesh.vertices[0]); }, /attachment\.vertices.*vertex/],
  ["triangle limit", ({ mesh }) => { mesh.triangles = Array(MAX_MESH_TRIANGLES + 1).fill(mesh.triangles[0]); }, /attachment\.triangles.*segitiga/],
  ["non-integer index", ({ mesh }) => { mesh.triangles[0]![0] = 0.5; }, /triangles\[0\]\[0\].*bulat/],
  ["out-of-range index", ({ mesh }) => { mesh.triangles[0]![0] = mesh.vertices.length; }, /triangles\[0\]\[0\].*bulat/],
  ["repeated index", ({ mesh }) => { mesh.triangles[0] = [0, 0, 2]; }, /triangles\[0\].*berbeda/],
  ["duplicate triangle", ({ mesh }) => { mesh.triangles[1] = [2, 0, 1]; }, /triangles\[1\].*duplikat/],
  ["degenerate UV triangle", ({ mesh }) => { mesh.vertices[1]!.v = 1; }, /triangles\[0\].*luas nol/],
  ["bound bone reference", ({ mesh }) => { mesh.vertices[0]!.weights[0]!.boneId = "missing"; }, /weights\[0\]\.boneId.*tidak ditemukan/],
  ["influence cap", ({ mesh }) => { mesh.vertices[0]!.weights = Array(MAX_MESH_INFLUENCES + 1).fill(mesh.vertices[0]!.weights[0]); }, /vertices\[0\]\.weights.*pengaruh/],
  ["duplicate weight bone", ({ mesh }) => {
    const weights = mesh.vertices[0]!.weights;
    weights.push({ ...weights[0]!, weight: 0.1 });
  }, /weights\[1\]\.boneId.*duplikat/],
  ["negative weight", ({ mesh }) => { mesh.vertices[0]!.weights[0]!.weight = -0.01; }, /weights\[0\]\.weight.*rentang/],
  ["overweight sum", ({ doc, mesh }) => {
    doc.bones.push({ ...doc.bones[0]!, id: "other-bone" });
    mesh.vertices[0]!.weights.push({ boneId: "other-bone", weight: 0.3 });
  }, /vertices\[0\]\.weights.*jumlah bobot/],
  ["non-mesh target", ({ track }) => { track.slotId = "slot-sequence"; }, /meshTracks\[0\]\.slotId.*slot mesh/],
  ["missing target", ({ track }) => { track.slotId = "missing"; }, /meshTracks\[0\]\.slotId.*tidak ditemukan/],
  ["duplicate track", ({ doc, track }) => { doc.clips[0]!.meshTracks!.push({ ...track, keys: [] }); }, /meshTracks\[1\]\.slotId.*duplikat/],
  ["duplicate key ID across track types", ({ doc, track }) => { track.keys[0]!.id = doc.clips[0]!.slotTracks![0]!.keys[0]!.id; }, /meshTracks.*\.id.*duplikat/],
  ["duplicate frame", ({ track }) => { track.keys[1]!.frame = track.keys[0]!.frame; }, /meshTracks.*\.frame.*duplikat/],
  ["out-of-range frame", ({ doc, track }) => { track.keys[0]!.frame = doc.clips[0]!.duration; }, /meshTracks.*\.frame.*bulat/],
  ["invalid interpolation", ({ track }) => { Object.assign(track.keys[0]!, { interp: "invalid" }); }, /meshTracks.*\.interp.*tidak didukung/],
  ["offset count", ({ track }) => { track.keys[0]!.offsets.pop(); }, /meshTracks.*\.offsets.*jumlah offset/],
  ["finite offsets", ({ track }) => { track.keys[0]!.offsets[0]!.y = Infinity; }, /offsets\[0\]\.y.*finite/],
  ["offset range", ({ track }) => { track.keys[0]!.offsets[0]!.x = MESH_COORD_LIMIT + 1; }, /offsets\[0\]\.x.*rentang/],
];

interface IKFixture {
  doc: ProjectDoc;
  clip: Clip;
  track: IKConstraintTrack;
  lower: Bone;
  tip: Bone;
}

function validIKDoc(): IKFixture {
  const doc = validRichDoc();
  const upper = doc.bones[0]!;
  const lower = { ...upper, id: "ik-lower", name: "Tulang bawah", parentId: upper.id };
  const tip = { ...upper, id: "ik-tip", name: "Tulang ujung", parentId: lower.id };
  doc.bones.push(lower, tip);
  const clip = doc.clips[0]!;
  const track: IKConstraintTrack = {
    upperBoneId: upper.id,
    lowerBoneId: lower.id,
    upperLimit: { min: -180, max: 180 },
    lowerLimit: { min: -65, max: 0 },
    keys: [
      { id: "ik-key-a", frame: 1, target: { x: -MAX_IK_COORD, y: MAX_IK_COORD }, pole: null, blend: 0, locked: true, interp: "step" },
      { id: "ik-key-b", frame: 2, target: { x: 12.5, y: -20.75 }, pole: { x: 200, y: 10 }, blend: 1, locked: false, interp: "easeInOut" },
    ],
  };
  clip.ikTracks = [track];
  return { doc, clip, track, lower, tip };
}

const invalidIK: [string, (fixture: IKFixture) => void, RegExp][] = [
  ["empty track collection", ({ clip }) => { clip.ikTracks = []; }, /ikTracks.*tidak boleh kosong/],
  ["empty key collection", ({ track }) => { track.keys = []; }, /ikTracks.*keys.*setidaknya satu/],
  ["unknown lower bone", ({ track }) => { track.lowerBoneId = "missing-lower"; }, /lowerBoneId.*tidak ditemukan/],
  ["unknown upper bone", ({ track }) => { track.upperBoneId = "missing-upper"; }, /upperBoneId.*tidak ditemukan/],
  ["non-direct parent", ({ track, tip }) => { track.lowerBoneId = tip.id; }, /upperBoneId.*induk langsung/],
  ["overlap between a lower and upper bone", ({ clip, track, lower, tip }) => {
    clip.ikTracks!.push({ upperBoneId: lower.id, lowerBoneId: tip.id, keys: [{ ...track.keys[0]!, id: "ik-key-c" }] });
  }, /ikTracks\[1\].*beberapa constraint/],
  ["non-finite limit", ({ track }) => { track.upperLimit!.min = NaN; }, /upperLimit\.min.*finite/],
  ["out-of-range limit", ({ track }) => { track.lowerLimit!.max = 181; }, /lowerLimit\.max.*rentang/],
  ["reversed limit", ({ track }) => { track.lowerLimit!.min = 1; }, /lowerLimit.*min.*lebih besar/],
  ["empty key ID", ({ track }) => { track.keys[0]!.id = ""; }, /ikTracks.*\.id.*teks/],
  ["duplicate FK key ID", ({ clip, track }) => { track.keys[0]!.id = clip.tracks[0]!.keys[0]!.id; }, /ikTracks.*\.id.*duplikat/],
  ["duplicate frame", ({ track }) => { track.keys[1]!.frame = track.keys[0]!.frame; }, /ikTracks.*\.frame.*duplikat/],
  ["fractional frame", ({ track }) => { track.keys[0]!.frame = 1.5; }, /ikTracks.*\.frame.*bulat/],
  ["out-of-range frame", ({ clip, track }) => { track.keys[0]!.frame = clip.duration; }, /ikTracks.*\.frame.*bulat/],
  ["non-finite target", ({ track }) => { track.keys[0]!.target.x = NaN; }, /target\.x.*finite/],
  ["out-of-range pole", ({ track }) => { track.keys[1]!.pole!.y = MAX_IK_COORD + 1; }, /pole\.y.*rentang/],
  ["missing pole", ({ track }) => { Reflect.deleteProperty(track.keys[0]!, "pole"); }, /ikTracks.*\.pole/],
  ["out-of-range blend", ({ track }) => { track.keys[0]!.blend = -0.01; }, /blend.*rentang/],
  ["non-boolean lock", ({ track }) => { Object.assign(track.keys[0]!, { locked: 1 }); }, /locked.*boolean/],
  ["unsupported interpolation", ({ track }) => { Object.assign(track.keys[0]!, { interp: "constructor" }); }, /interp.*tidak didukung/],
];

describe("project document runtime validation", () => {
  it("accepts built-in blank, front-sample, and side-sample documents", () => {
    for (const doc of [blankDoc(1920, 1080, 24, "Kosong"), sampleDoc(1024, 1024, 30, "Depan"), sideSampleDoc(1080, 1920, 24, "Samping")]) {
      expect(parseProjectDoc(doc)).toEqual(doc);
    }
  });

  it("accepts valid nested attachments, sources, tracks, markers, overrides, and swaps", () => {
    const doc = validRichDoc();
    expect(parseProjectDoc(doc)).toEqual(doc);
    expect(parseProjectDoc(JSON.stringify(doc))).toEqual(doc);
    expect(() => parseProjectDoc("{")).toThrow(/teks bukan JSON yang valid/i);
  });

  it.each([
    ["left", 0, "x", 1.99, /assets\[3\]\.slice\.polygon\[0\]\.x.*persegi irisan/i],
    ["right", 1, "x", 14.01, /assets\[3\]\.slice\.polygon\[1\]\.x.*persegi irisan/i],
    ["top", 0, "y", 2.99, /assets\[3\]\.slice\.polygon\[0\]\.y.*persegi irisan/i],
    ["bottom", 2, "y", 18.01, /assets\[3\]\.slice\.polygon\[2\]\.y.*persegi irisan/i],
  ] as const)("rejects polygon vertices beyond the %s edge", (_edge, pointIndex, axis, value, error) => {
    const doc = validRichDoc();
    doc.assets[3]!.slice!.polygon![pointIndex]![axis] = value;
    expect(() => parseProjectDoc(doc)).toThrow(error);
  });

  it("round-trips a skinned mesh, deformation track and swap to an image with different dimensions", () => {
    const { doc } = validMeshDoc();
    expect(parseProjectDoc(JSON.stringify(doc))).toEqual(doc);
  });

  it.each(invalidMeshes)("rejects invalid mesh %s", (_name, change, error) => {
    const fixture = validMeshDoc();
    change(fixture);
    expect(() => parseProjectDoc(fixture.doc)).toThrow(error);
  });

  it("round-trips bounded IK tracks and allows the same chain in different clips", () => {
    const { doc, clip } = validIKDoc();
    doc.clips.push({ ...clip, id: "another-ik-clip", name: "Langkah lain" });
    expect(parseProjectDoc(JSON.stringify(doc))).toEqual(doc);
  });

  it.each(invalidIK)("rejects invalid IK %s", (_name, change, error) => {
    const fixture = validIKDoc();
    change(fixture);
    expect(() => parseProjectDoc(fixture.doc)).toThrow(error);
  });

  it("round-trips optional rotation modes and keeps legacy omissions absent", () => {
    const doc = validRichDoc();
    const boneKeys = doc.clips[0]!.tracks[0]!.keys;
    boneKeys[0]!.rotationMode = "shortest";
    boneKeys[1]!.rotationMode = "continuous";
    const slotKeys = doc.clips[0]!.slotTracks![0]!.keys;
    slotKeys[0]!.rotationMode = "continuous";
    slotKeys[1]!.rotationMode = "shortest";

    const serialized = JSON.stringify(doc);
    expect(parseProjectDoc(serialized)).toEqual(doc);
    expect(JSON.parse(serialized)).toEqual(doc);
    expect(doc.clips[0]!.tracks[0]!.keys.map((key) => key.rotationMode)).toEqual(["shortest", "continuous"]);
    expect(doc.clips[0]!.slotTracks![0]!.keys.map((key) => key.rotationMode)).toEqual(["continuous", "shortest"]);
  });

  it.each(["legacy", "spin", "", null])("rejects unsupported bone and slot rotation mode %s", (rotationMode) => {
    const boneDoc = validRichDoc();
    Object.assign(boneDoc.clips[0]!.tracks[0]!.keys[0]!, { rotationMode });
    expect(() => parseProjectDoc(boneDoc)).toThrow(/rotationMode.*tidak didukung/i);

    const slotDoc = validRichDoc();
    Object.assign(slotDoc.clips[0]!.slotTracks![0]!.keys[0]!, { rotationMode });
    expect(() => parseProjectDoc(slotDoc)).toThrow(/rotationMode.*tidak didukung/i);
  });

  it("round-trips optional fractional exposure registration on attachments and clip overrides", () => {
    const doc = validRichDoc();
    const attachment = doc.slots[1]!.attachment;
    if (attachment.kind !== "sequence") throw new Error("Expected a sequence fixture");
    attachment.frames[0]!.offsetX = -12.25;
    doc.clips[0]!.sequenceOverrides!["slot-sequence"]![0]!.offsetY = MAX_EXPOSURE_OFFSET;

    expect(parseProjectDoc(JSON.stringify(doc))).toEqual(doc);
  });

  it.each([NaN, Infinity, -MAX_EXPOSURE_OFFSET - 1])("rejects invalid exposure offsets (%s) on attachments and clip overrides", (offset) => {
    const doc = validRichDoc();
    const attachment = doc.slots[1]!.attachment;
    if (attachment.kind !== "sequence") throw new Error("Expected a sequence fixture");
    attachment.frames[0]!.offsetX = offset;
    expect(() => parseProjectDoc(doc)).toThrow(/attachment\.frames\[0\]\.offsetX/);

    delete attachment.frames[0]!.offsetX;
    doc.clips[0]!.sequenceOverrides!["slot-sequence"]![0]!.offsetY = offset;
    expect(() => parseProjectDoc(doc)).toThrow(/sequenceOverrides\.slot-sequence\[0\]\.offsetY/);
  });

  it("accepts a zero-length bone used as a slot anchor", () => {
    const doc = blank();
    doc.bones[0]!.length = 0;
    expect(parseProjectDoc(doc)).toEqual(doc);
  });

  it("migrates the immutable v0 fixture and retains its rig, artwork, sequence, and animation", () => {
    const migrated = migrateProjectDoc(legacyProjectV0);
    expect(migrated).toMatchObject({ schemaVersion: 1, name: "Legacy fixture", width: 64, height: 64 });
    expect(migrated.assets).toMatchObject([
      { id: "body", kind: "procedural", proceduralId: "fixture-body", width: 16, height: 20 },
      { id: "head-a", kind: "procedural", proceduralId: "fixture-head-a", width: 8, height: 8 },
      { id: "head-b", kind: "procedural", proceduralId: "fixture-head-b", width: 8, height: 8 },
    ]);
    expect(migrated.bones).toMatchObject([
      { id: "root", name: "Root", parentId: null, restX: 32, restY: 52, restRotation: 0, length: 12 },
      { id: "head", name: "Head", parentId: "root", restX: 0, restY: -18, restRotation: 0, length: 8 },
    ]);
    expect(migrated.slots[0]).toMatchObject({ id: "body-slot", boneId: "root", attachment: { kind: "sprite", assetId: "body" } });
    expect(migrated.slots[1]).toMatchObject({
      id: "head-slot", boneId: "head",
      attachment: { kind: "sequence", loop: true, frames: [
        { id: "head-frame-a", assetId: "head-a", duration: 1 },
        { id: "head-frame-b", assetId: "head-b", duration: 1 },
      ] },
    });
    expect(migrated.clips[0]?.tracks[0]?.keys.map((key) => key.rotationMode)).toEqual([undefined, undefined]);

    expect(migrated.clips[0]).toMatchObject({
      id: "idle", name: "Idle", duration: 2, loop: true,
      tracks: [{ boneId: "head", keys: [
        { id: "head-key-0", frame: 0, x: 0, y: -18, rotation: -2, interp: "linear" },
        { id: "head-key-1", frame: 1, x: 0, y: -18, rotation: 2, interp: "linear" },
      ] }],
    });
    expect(legacyProjectV0).toHaveProperty("schemaVersion", 0);
  });

  it("returns a schema-v1 document and preserves editor-supported optional omissions", () => {
    const legacy = JSON.parse(JSON.stringify(sampleDoc(640, 480, 24, "Lama"))) as unknown as Record<string, unknown>;
    delete legacy.schemaVersion;
    delete legacy.flipX;
    delete legacy.facing;
    delete legacy.sampleVersion;
    delete legacy.artworkSources;
    expect(migrateProjectDoc(legacy).schemaVersion).toBe(1);
    expect(migrateProjectDoc(legacy).flipX).toBeUndefined();
    expect(migrateProjectDoc(legacy).clips[0]?.meshTracks).toBeUndefined();
    expect(migrateProjectDoc(legacy).clips[0]?.ikTracks).toBeUndefined();
    expect(() => parseProjectDoc(legacy)).toThrow(/gunakan migrateProjectDoc/i);
    const versionZero: Record<string, unknown> = { ...blank(), schemaVersion: 0 };
    expect(migrateProjectDoc(versionZero).schemaVersion).toBe(1);
    expect(migrateProjectDoc(JSON.stringify(versionZero)).schemaVersion).toBe(1);
  });

  it("rejects unsupported schema versions and cannot migrate documents missing required structure", () => {
    expect(() => migrateProjectDoc({ ...blank(), schemaVersion: 2 })).toThrow(/versi dokumen tidak didukung/i);
    expect(() => migrateProjectDoc({ ...blank(), schemaVersion: -1 })).toThrow(/versi dokumen tidak didukung/i);
    expect(() => parseProjectDoc({ ...blank(), activeClipId: "missing" })).toThrow(/activeClipId.*tidak ditemukan/i);
    expect(() => parseProjectDoc({ ...blank(), clips: [] })).toThrow(/clips.*setidaknya satu/i);
  });

  it("rejects missing nested asset, bone, slot, and artwork-source references", () => {
    const sprite = validRichDoc();
    (sprite.slots[0]!.attachment as { kind: "sprite"; assetId: string }).assetId = "missing-asset";
    expect(() => parseProjectDoc(sprite)).toThrow(/attachment\.assetId.*tidak ditemukan/i);

    const track = validRichDoc();
    track.clips[0]!.tracks[0]!.boneId = "missing-bone";
    expect(() => parseProjectDoc(track)).toThrow(/tracks\[0\]\.boneId.*tidak ditemukan/i);

    const slotBone = validRichDoc();
    slotBone.slots[0]!.boneId = "missing-bone";
    expect(() => parseProjectDoc(slotBone)).toThrow(/slots\[0\]\.boneId.*tidak ditemukan/i);

    const duplicateTrack = validRichDoc();
    duplicateTrack.clips[0]!.tracks.push({ boneId: duplicateTrack.bones[0]!.id, keys: [] });
    expect(() => parseProjectDoc(duplicateTrack)).toThrow(/track tulang duplikat/i);

    const artwork = validRichDoc();
    artwork.slots[1]!.sourceId = "missing-source";
    expect(() => parseProjectDoc(artwork)).toThrow(/sourceId.*tidak ditemukan/i);

    const slicedAsset = validRichDoc();
    slicedAsset.assets.find((asset) => asset.id === "slice-art")!.slice!.sourceId = "missing-source";
    expect(() => parseProjectDoc(slicedAsset)).toThrow(/slice\.sourceId.*tidak ditemukan/i);
  });

  it("rejects missing references in sequence exposures, overrides, and attachment swaps", () => {
    const sequence = validRichDoc();
    const attachment = sequence.slots[1]!.attachment;
    if (attachment.kind === "sequence") attachment.frames[0]!.assetId = "missing";
    expect(() => parseProjectDoc(sequence)).toThrow(/frames\[0\]\.assetId.*tidak ditemukan/i);

    const override = validRichDoc();
    override.clips[0]!.sequenceOverrides!["slot-sequence"]![0]!.assetId = "missing";
    expect(() => parseProjectDoc(override)).toThrow(/sequenceOverrides.*assetId.*tidak ditemukan/i);

    const swap = validRichDoc();
    swap.clips[0]!.attachmentSwaps!["slot-sprite"]![0]!.assetId = "missing";
    expect(() => parseProjectDoc(swap)).toThrow(/attachmentSwaps.*assetId.*tidak ditemukan/i);
  });

  it("rejects invalid, duplicate, or orphaned slot transform tracks", () => {
    const missingSlot = validRichDoc();
    missingSlot.clips[0]!.slotTracks![0]!.slotId = "missing-slot";
    expect(() => parseProjectDoc(missingSlot)).toThrow(/slotTracks\[0\]\.slotId.*tidak ditemukan/i);

    const duplicateTrack = validRichDoc();
    duplicateTrack.clips[0]!.slotTracks!.push({ slotId: "slot-sprite", keys: [] });
    expect(() => parseProjectDoc(duplicateTrack)).toThrow(/track slot duplikat/i);

    const duplicateFrame = validRichDoc();
    duplicateFrame.clips[0]!.slotTracks![0]!.keys[1]!.frame = 0;
    expect(() => parseProjectDoc(duplicateFrame)).toThrow(/keyframe duplikat pada track\/frame/i);

    const duplicateId = validRichDoc();
    duplicateId.clips[0]!.slotTracks![0]!.keys[0]!.id = duplicateId.clips[0]!.tracks[0]!.keys[0]!.id;
    expect(() => parseProjectDoc(duplicateId)).toThrow(/ID keyframe duplikat/i);

    const invalidOpacity = validRichDoc();
    invalidOpacity.clips[0]!.slotTracks![0]!.keys[0]!.opacity = 2;
    expect(() => parseProjectDoc(invalidOpacity)).toThrow(/slotTracks.*opacity.*rentang/i);
  });

  it("rejects cyclic bone hierarchies", () => {
    const doc = blank();
    const root = doc.bones[0]!;
    doc.bones.push({ id: "child", name: "Child", parentId: root.id, restX: 0, restY: 0, restRotation: 0, length: 1 });
    root.parentId = "child";
    expect(() => parseProjectDoc(doc)).toThrow(/hierarki memiliki siklus/i);
  });

  it("rejects non-finite values in document and nested transforms", () => {
    expect(() => parseProjectDoc({ ...blank(), width: Infinity })).toThrow(/width.*finite/i);
    const doc = validRichDoc();
    doc.clips[0]!.tracks[0]!.keys[0]!.rotation = Number.NaN;
    expect(() => parseProjectDoc(doc)).toThrow(/rotation.*finite/i);
  });

  it("rejects duplicate global IDs, tracks, keyframes, and marker frames", () => {
    const ids = blank();
    ids.assets.push({ id: ids.bones[0]!.id, name: "Duplicate", kind: "procedural", proceduralId: "torso", width: 1, height: 1 });
    expect(() => parseProjectDoc(ids)).toThrow(/ID duplikat/i);

    const doc = validRichDoc();
    doc.clips[0]!.tracks[0]!.keys[1]!.frame = 0;
    expect(() => parseProjectDoc(doc)).toThrow(/keyframe duplikat pada track\/frame/i);

    const duplicateKeyId = validRichDoc();
    duplicateKeyId.clips[0]!.tracks[0]!.keys[1]!.id = duplicateKeyId.clips[0]!.tracks[0]!.keys[0]!.id;
    expect(() => parseProjectDoc(duplicateKeyId)).toThrow(/ID keyframe duplikat/i);

    const duplicateNestedId = validRichDoc();
    duplicateNestedId.clips[0]!.markers[0]!.id = duplicateNestedId.clips[0]!.tracks[0]!.keys[0]!.id;
    expect(() => parseProjectDoc(duplicateNestedId)).toThrow(/ID penanda duplikat dalam clip/i);

    const marker = validRichDoc();
    marker.clips[0]!.markers.push({ id: "marker-b", frame: 6, label: "Duplicate frame" });
    expect(() => parseProjectDoc(marker)).toThrow(/penanda duplikat pada frame/i);
  });

  it("rejects out-of-range frames, invalid exposure durations, and unknown interpolation variants", () => {
    const key = validRichDoc();
    key.clips[0]!.tracks[0]!.keys[0]!.frame = 48;
    expect(() => parseProjectDoc(key)).toThrow(/frame.*bilangan bulat/i);

    const fractionalKey = validRichDoc();
    fractionalKey.clips[0]!.tracks[0]!.keys[0]!.frame = 0.5;
    expect(() => parseProjectDoc(fractionalKey)).toThrow(/frame.*bilangan bulat/i);

    const clipDuration = validRichDoc();
    clipDuration.clips[0]!.duration = 0;
    expect(() => parseProjectDoc(clipDuration)).toThrow(/duration.*bilangan bulat/i);

    const duration = validRichDoc();
    const sequence = duration.slots[1]!.attachment;
    if (sequence.kind === "sequence") sequence.frames[0]!.duration = 0;
    expect(() => parseProjectDoc(duration)).toThrow(/duration.*bilangan bulat/i);

    const interp = validRichDoc();
    interp.clips[0]!.tracks[0]!.keys[0]!.interp = "bezier" as "smooth";
    expect(() => parseProjectDoc(interp)).toThrow(/interpolasi tidak didukung/i);

    const marker = validRichDoc();
    marker.clips[0]!.markers[0]!.frame = 48;
    expect(() => parseProjectDoc(marker)).toThrow(/markers\[0\]\.frame.*bilangan bulat/i);
  });

  it("rejects malformed discriminated unions and invalid optional fields", () => {
    const attachment = validRichDoc();
    attachment.slots[0]!.attachment = { kind: "sound", assetId: "sprite-a" } as never;
    expect(() => parseProjectDoc(attachment)).toThrow(/jenis attachment tidak didukung/i);

    const optional = validRichDoc();
    optional.facing = "left" as "depan";
    expect(() => parseProjectDoc(optional)).toThrow(/arah karakter tidak didukung/i);

    const mime = validRichDoc();
    const imageAsset = mime.assets.find((asset) => asset.kind === "blob")!;
    imageAsset.mime = "constructor";
    expect(() => parseProjectDoc(mime)).toThrow(/tipe MIME tidak didukung/i);

    const override = validRichDoc();
    override.clips[0]!.sequenceOverrides = { "missing-slot": [] };
    expect(() => parseProjectDoc(override)).toThrow(/sequenceOverrides\.missing-slot.*tidak ditemukan/i);
  });
});
