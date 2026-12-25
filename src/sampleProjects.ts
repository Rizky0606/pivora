import {
  BONE_ROLE_LABELS,
  PRESET_CLIPS,
  SIDE_PRESET_CLIPS,
  buildPresetClip,
  faceAssetIdsFor,
  handSwapTargets,
  matchBoneRoles,
  type FaceRole,
} from "./animationPresets";
import { uid, type Asset, type Bone, type BoneRole, type ProjectDoc, type Slot } from "./model";
import { PROCEDURAL_SIZES } from "./sampleArtwork";
import { bakeSampleGait, sampleGaitKind } from "./sampleGait";
import { artworkPart, fantasyArtworkSize, fantasyId, isFantasyArtwork } from "./fantasyArtwork";

function proceduralAsset(id: string, name: string, proceduralId: string): Asset {
  const size = PROCEDURAL_SIZES[proceduralId] ?? { width: 200, height: 200 };
  return {
    id,
    name,
    kind: "procedural",
    proceduralId,
    width: size.width,
    height: size.height,
  };
}

/**
 * Add any missing preset clips to a stored sample document (mutates the
 * draft, returns true when something changed). Existing clips — including
 * user edits to Melambai — are preserved; only absent presets are added,
 * built from the document's current bones. Preset clips are ordered first
 * in library order, user clips after.
 */
export function ensurePresetClips(draft: ProjectDoc): boolean {
  const missing = PRESET_CLIPS.filter(
    (spec) => !draft.clips.some((c) => c.id === spec.id),
  );
  if (missing.length === 0) return false;
  const { roles, missing: missingRoles } = matchBoneRoles(draft);
  const essential: BoneRole[] = [
    "root", "pinggul", "dada", "kepala",
    "lenganAtasKanan", "lenganAtasKiri", "kakiKanan", "kakiKiri",
  ];
  if (essential.some((role) => missingRoles.includes(role))) return false;
  if (!draft.assets.some((a) => a.proceduralId && artworkPart(a.proceduralId) === "faceSemangat")) {
    const asset = proceduralAsset("aset-wajah-semangat", "Wajah semangat", "faceSemangat");
    if ((draft.sampleVersion ?? 0) >= 5) asset.proceduralId = fantasyId("faceSemangat");
    draft.assets.push(asset);
  }
  const faceSlot = draft.slots.find((s) => s.attachment.kind === "sequence") ?? null;
  const scale = Math.min(draft.width, draft.height) / 1024;
  for (const spec of missing) {
    draft.clips.push(
      buildPresetClip(spec, roles, {
        faceSlotId: faceSlot?.id ?? null,
        faceAssetIds: faceAssetIdsFor(draft, "depan"),
        scale,
        handTargets: handSwapTargets(draft, roles),
      }),
    );
  }
  const order = new Map(PRESET_CLIPS.map((spec, i) => [spec.id, i]));
  draft.clips.sort(
    (a, b) =>
      (order.get(a.id) ?? PRESET_CLIPS.length) -
      (order.get(b.id) ?? PRESET_CLIPS.length),
  );
  return true;
}

/**
 * One-time upgrade of the stored front sample's generated artwork and rig
 * metadata to sampleVersion 4. Existing clip tracks are preserved so saved
 * keyframes and interpolation choices are never overwritten. Other projects
 * are untouched.
 */
export function refreshSampleAssets(draft: ProjectDoc): boolean {
  const staleSize = draft.assets.some((a) => {
    if (a.kind !== "procedural" || !a.proceduralId) return false;
    const size = PROCEDURAL_SIZES[a.proceduralId];
    return size !== undefined && (a.width !== size.width || a.height !== size.height);
  });
  const staleVersion = (draft.sampleVersion ?? 0) < 4;
  if (!staleSize && !staleVersion) return false;
  for (const asset of draft.assets) {
    if (asset.kind !== "procedural" || !asset.proceduralId) continue;
    const size = PROCEDURAL_SIZES[asset.proceduralId];
    if (size) {
      asset.width = size.width;
      asset.height = size.height;
    }
  }
  draft.sampleVersion = 4;
  draft.facing = draft.facing ?? "depan";
  draft.flipX = draft.flipX ?? false;
  const scale = Math.min(draft.width, draft.height) / 1024;

  // Hand assets (open fingered hand + fist) if not present yet.
  if (!draft.assets.some((a) => a.proceduralId === "handOpen")) {
    draft.assets.push(
      proceduralAsset("aset-tangan-terbuka", "Tangan terbuka berjari (contoh)", "handOpen"),
    );
  }
  if (!draft.assets.some((a) => a.proceduralId === "handFist")) {
    draft.assets.push(
      proceduralAsset("aset-tangan-kepalan", "Tangan kepalan (contoh)", "handFist"),
    );
  }
  const openAsset = draft.assets.find((a) => a.proceduralId === "handOpen");

  // Hand bones + slots under each forearm, if missing.
  const handDefs = [
    {
      boneId: "bone-tangan-kanan", name: "Tangan kanan",
      parentId: "bone-lengan-bawah-kanan", slotId: "slot-tangan-kanan",
      slotName: "Tangan kanan (terbuka/kepalan)", z: 10, mirror: 1,
    },
    {
      boneId: "bone-tangan-kiri", name: "Tangan kiri",
      parentId: "bone-lengan-bawah-kiri", slotId: "slot-tangan-kiri",
      slotName: "Tangan kiri (terbuka/kepalan)", z: 5, mirror: -1,
    },
  ] as const;
  for (const def of handDefs) {
    const parent = draft.bones.find((b) => b.id === def.parentId);
    if (!parent || !openAsset) continue;
    if (!draft.bones.some((b) => b.id === def.boneId)) {
      draft.bones.push({
        id: def.boneId,
        name: def.name,
        parentId: def.parentId,
        restX: 0,
        restY: 132 * scale,
        restRotation: 0,
        length: 90 * scale,
      });
    }
    if (!draft.slots.some((s) => s.id === def.slotId)) {
      draft.slots.push({
        id: def.slotId,
        name: def.slotName,
        boneId: def.boneId,
        visible: true,
        locked: false,
        z: def.z,
        x: 0,
        y: 0,
        rotation: 0,
        scaleX: def.mirror * scale,
        scaleY: scale,
        opacity: 1,
        pivotX: 0.5,
        pivotY: 0.14,
        attachment: { kind: "sprite", assetId: openAsset.id },
      });
    }
  }

  const pivots: Record<string, { pivotY: number; scaleX?: number }> = {
    "slot-kaki-kiri": { pivotY: 0.065, scaleX: -1 },
    "slot-kaki-kanan": { pivotY: 0.065 },
    "slot-lengan-atas-kiri": { pivotY: 0.094 },
    "slot-lengan-bawah-kiri": { pivotY: 0.102, scaleX: -1 },
    "slot-lengan-atas-kanan": { pivotY: 0.094 },
    "slot-lengan-bawah-kanan": { pivotY: 0.102 },
  };
  for (const slot of draft.slots) {
    const pivot = pivots[slot.id];
    if (pivot) {
      slot.pivotY = pivot.pivotY;
      if (pivot.scaleX !== undefined) {
        slot.scaleX = pivot.scaleX * Math.abs(slot.scaleX || 1);
      }
    }
    if (slot.id === "slot-wajah") slot.y = -10 * scale;
  }
  return true;
}

/** Scale a 1024-stage sample design into the requested canvas, centred. */
function scaleSampleDoc(doc: ProjectDoc): ProjectDoc {
  const { width, height } = doc;
  const s = Math.min(width, height) / 1024;
  if (Math.abs(s - 1) <= 0.001 && width === 1024 && height === 1024) return doc;
  const offsetX = (width - 1024 * s) / 2;
  const offsetY = (height - 1024 * s) / 2;
  for (const bone of doc.bones) {
    if (bone.parentId === null) {
      bone.restX = bone.restX * s + offsetX;
      bone.restY = bone.restY * s + offsetY;
    } else {
      bone.restX *= s;
      bone.restY *= s;
    }
    bone.length *= s;
  }
  for (const sl of doc.slots) {
    sl.x *= s;
    sl.y *= s;
    sl.scaleX *= s;
    sl.scaleY *= s;
  }
  for (const presetClip of doc.clips) {
    for (const track of presetClip.tracks) {
      const bone = doc.bones.find((b) => b.id === track.boneId);
      for (const k of track.keys) {
        if (bone && bone.parentId === null) {
          k.x = k.x * s + offsetX;
          k.y = k.y * s + offsetY;
        } else {
          k.x *= s;
          k.y *= s;
        }
      }
    }
  }
  return doc;
}

/**
 * Built-in hybrid sample: cut-out body parts on a bone hierarchy plus a
 * frame-by-frame face sequence, with the preset clip library (Diam,
 * Melambai, Berjalan, Berlari, Memukul, Melompat). Designed on a
 * 1024x1024 stage, then scaled/centered into the requested canvas.
 */
export function sampleDoc(width: number, height: number, fps: number, name: string): ProjectDoc {
  const assets: Asset[] = [
    proceduralAsset("aset-badan", "Badan (contoh)", "torso"),
    proceduralAsset("aset-kepala", "Kepala (contoh)", "head"),
    proceduralAsset("aset-lengan-atas", "Lengan atas (contoh)", "armUpper"),
    proceduralAsset("aset-lengan-bawah", "Lengan bawah (contoh)", "armFore"),
    proceduralAsset("aset-tangan-terbuka", "Tangan terbuka berjari (contoh)", "handOpen"),
    proceduralAsset("aset-tangan-kepalan", "Tangan kepalan (contoh)", "handFist"),
    proceduralAsset("aset-kaki", "Kaki (contoh)", "leg"),
    proceduralAsset("aset-wajah-senyum", "Wajah senyum", "faceSenyum"),
    proceduralAsset("aset-wajah-kedip", "Wajah kedip", "faceKedip"),
    proceduralAsset("aset-wajah-kaget", "Wajah kaget", "faceKaget"),
    proceduralAsset("aset-wajah-lebar", "Wajah senyum lebar", "faceLebar"),
    proceduralAsset("aset-wajah-semangat", "Wajah semangat", "faceSemangat"),
  ];

  const bones: Bone[] = [
    { id: "bone-root", name: "Root", parentId: null, restX: 512, restY: 884, restRotation: 0, length: 60 },
    { id: "bone-pinggul", name: "Pinggul", parentId: "bone-root", restX: 0, restY: -264, restRotation: 0, length: 90 },
    { id: "bone-dada", name: "Dada", parentId: "bone-pinggul", restX: 0, restY: -170, restRotation: 0, length: 110 },
    { id: "bone-kepala", name: "Kepala", parentId: "bone-dada", restX: 0, restY: -148, restRotation: 0, length: 90 },
    { id: "bone-lengan-atas-kanan", name: "Lengan atas kanan", parentId: "bone-dada", restX: 122, restY: -112, restRotation: -24, length: 170 },
    { id: "bone-lengan-bawah-kanan", name: "Lengan bawah kanan", parentId: "bone-lengan-atas-kanan", restX: 0, restY: 168, restRotation: -8, length: 150 },
    { id: "bone-lengan-atas-kiri", name: "Lengan atas kiri", parentId: "bone-dada", restX: -122, restY: -112, restRotation: 16, length: 170 },
    { id: "bone-lengan-bawah-kiri", name: "Lengan bawah kiri", parentId: "bone-lengan-atas-kiri", restX: 0, restY: 168, restRotation: 6, length: 150 },
    { id: "bone-tangan-kanan", name: "Tangan kanan", parentId: "bone-lengan-bawah-kanan", restX: 0, restY: 132, restRotation: 0, length: 90 },
    { id: "bone-tangan-kiri", name: "Tangan kiri", parentId: "bone-lengan-bawah-kiri", restX: 0, restY: 132, restRotation: 0, length: 90 },
    { id: "bone-kaki-kanan", name: "Kaki kanan", parentId: "bone-pinggul", restX: 72, restY: 6, restRotation: -5, length: 230 },
    { id: "bone-kaki-kiri", name: "Kaki kiri", parentId: "bone-pinggul", restX: -72, restY: 6, restRotation: 5, length: 230 },
  ];

  const slot = (
    partial: Partial<Slot> & Pick<Slot, "id" | "name" | "boneId" | "z" | "attachment">,
  ): Slot => ({
    visible: true,
    locked: false,
    x: 0,
    y: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    pivotX: 0.5,
    pivotY: 0.5,
    ...partial,
  });

  const slots: Slot[] = [
    slot({ id: "slot-kaki-kiri", name: "Kaki kiri", boneId: "bone-kaki-kiri", z: 1, pivotY: 0.065, scaleX: -1, attachment: { kind: "sprite", assetId: "aset-kaki" } }),
    slot({ id: "slot-kaki-kanan", name: "Kaki kanan", boneId: "bone-kaki-kanan", z: 2, pivotY: 0.065, attachment: { kind: "sprite", assetId: "aset-kaki" } }),
    slot({ id: "slot-lengan-atas-kiri", name: "Lengan atas kiri", boneId: "bone-lengan-atas-kiri", z: 3, pivotY: 0.094, attachment: { kind: "sprite", assetId: "aset-lengan-atas" } }),
    slot({ id: "slot-lengan-bawah-kiri", name: "Lengan bawah kiri", boneId: "bone-lengan-bawah-kiri", z: 4, pivotY: 0.102, scaleX: -1, attachment: { kind: "sprite", assetId: "aset-lengan-bawah" } }),
    slot({ id: "slot-tangan-kiri", name: "Tangan kiri (terbuka/kepalan)", boneId: "bone-tangan-kiri", z: 5, pivotY: 0.14, scaleX: -1, attachment: { kind: "sprite", assetId: "aset-tangan-terbuka" } }),
    slot({ id: "slot-badan", name: "Badan", boneId: "bone-dada", z: 6, y: 44, attachment: { kind: "sprite", assetId: "aset-badan" } }),
    slot({ id: "slot-kepala", name: "Kepala", boneId: "bone-kepala", z: 7, y: -12, attachment: { kind: "sprite", assetId: "aset-kepala" } }),
    slot({
      id: "slot-wajah",
      name: "Wajah (frame per frame)",
      boneId: "bone-kepala",
      z: 8,
      y: -10,
      attachment: {
        kind: "sequence",
        loop: true,
        frames: [
          { id: uid("frm"), assetId: "aset-wajah-senyum", duration: 10 },
          { id: uid("frm"), assetId: "aset-wajah-kedip", duration: 4 },
          { id: uid("frm"), assetId: "aset-wajah-senyum", duration: 10 },
          { id: uid("frm"), assetId: "aset-wajah-kedip", duration: 4 },
          { id: uid("frm"), assetId: "aset-wajah-kaget", duration: 8 },
          { id: uid("frm"), assetId: "aset-wajah-kedip", duration: 4 },
          { id: uid("frm"), assetId: "aset-wajah-lebar", duration: 8 },
        ],
      },
    }),
    slot({ id: "slot-lengan-atas-kanan", name: "Lengan atas kanan", boneId: "bone-lengan-atas-kanan", z: 9, pivotY: 0.094, attachment: { kind: "sprite", assetId: "aset-lengan-atas" } }),
    slot({ id: "slot-lengan-bawah-kanan", name: "Lengan bawah kanan", boneId: "bone-lengan-bawah-kanan", z: 10, pivotY: 0.102, attachment: { kind: "sprite", assetId: "aset-lengan-bawah" } }),
    slot({ id: "slot-tangan-kanan", name: "Tangan kanan (terbuka/kepalan)", boneId: "bone-tangan-kanan", z: 11, pivotY: 0.14, attachment: { kind: "sprite", assetId: "aset-tangan-terbuka" } }),
  ];

  const bonesByRole: Partial<Record<BoneRole, Bone>> = {};
  for (const bone of bones) {
    const role = (Object.entries(BONE_ROLE_LABELS) as [BoneRole, string][]).find(
      ([, label]) => label === bone.name,
    )?.[0];
    if (role) {
      bonesByRole[role] = bone;
      bone.presetRoles = [role];
    }
  }
  const faceAssetIds: Record<FaceRole, string> = {
    senyum: "aset-wajah-senyum",
    kedip: "aset-wajah-kedip",
    kaget: "aset-wajah-kaget",
    lebar: "aset-wajah-lebar",
    semangat: "aset-wajah-semangat",
  };
  const docDraft: ProjectDoc = {
    schemaVersion: 1, name, width, height, fps, background: null,
    assets, bones, slots, clips: [], activeClipId: "clip-melambai",
  };
  const clips = PRESET_CLIPS.map((spec) =>
    buildPresetClip(spec, bonesByRole, {
      faceSlotId: "slot-wajah",
      faceAssetIds,
      handTargets: handSwapTargets(docDraft, bonesByRole),
    }),
  );

  const doc: ProjectDoc = {
    schemaVersion: 1,
    name,
    width,
    height,
    fps,
    background: null,
    assets,
    bones,
    slots,
    clips,
    activeClipId: "clip-melambai",
    flipX: false,
    facing: "depan",
    sampleVersion: 4,
  };

  scaleSampleDoc(doc);
  refreshSampleArtwork(doc);
  return doc;
}

/**
 * Built-in side-view sample: character facing RIGHT with near
 * (dekat) and far (jauh, darker/behind) limbs, full joints — shoulder,
 * elbow, wrist; hip, knee, ankle — fingered open/fist hands, and a
 * frame-by-frame profile face. Walk/run presets are real side gait
 * cycles. Flip (doc.flipX) mirrors it to face left. Designed on a
 * 1024x1024 stage, then scaled/centred into the requested canvas.
 */
export function sideSampleDoc(
  width: number, height: number, fps: number, name: string,
): ProjectDoc {
  const assets: Asset[] = [
    proceduralAsset("aset-samping-badan", "Badan samping (contoh)", "sideTorso"),
    proceduralAsset("aset-samping-kepala", "Kepala samping (contoh)", "sideHead"),
    proceduralAsset("aset-samping-lengan-atas-dekat", "Lengan atas dekat (contoh)", "sideArmUpper"),
    proceduralAsset("aset-samping-lengan-bawah-dekat", "Lengan bawah dekat (contoh)", "sideArmFore"),
    proceduralAsset("aset-samping-tangan-dekat", "Tangan dekat terbuka berjari (contoh)", "sideHandOpen"),
    proceduralAsset("aset-samping-kepalan-dekat", "Tangan dekat kepalan (contoh)", "sideHandFist"),
    proceduralAsset("aset-samping-lengan-atas-jauh", "Lengan atas jauh (contoh)", "sideArmUpperFar"),
    proceduralAsset("aset-samping-lengan-bawah-jauh", "Lengan bawah jauh (contoh)", "sideArmForeFar"),
    proceduralAsset("aset-samping-tangan-jauh", "Tangan jauh terbuka berjari (contoh)", "sideHandOpenFar"),
    proceduralAsset("aset-samping-kepalan-jauh", "Tangan jauh kepalan (contoh)", "sideHandFistFar"),
    proceduralAsset("aset-samping-paha-dekat", "Paha dekat (contoh)", "sideThigh"),
    proceduralAsset("aset-samping-betis-dekat", "Betis dekat (contoh)", "sideShin"),
    proceduralAsset("aset-samping-kaki-dekat", "Kaki/sepatu dekat (contoh)", "sideFoot"),
    proceduralAsset("aset-samping-paha-jauh", "Paha jauh (contoh)", "sideThighFar"),
    proceduralAsset("aset-samping-betis-jauh", "Betis jauh (contoh)", "sideShinFar"),
    proceduralAsset("aset-samping-kaki-jauh", "Kaki/sepatu jauh (contoh)", "sideFootFar"),
    proceduralAsset("aset-wajah-samping-senyum", "Wajah samping senyum", "faceSideSenyum"),
    proceduralAsset("aset-wajah-samping-kedip", "Wajah samping kedip", "faceSideKedip"),
    proceduralAsset("aset-wajah-samping-kaget", "Wajah samping kaget", "faceSideKaget"),
    proceduralAsset("aset-wajah-samping-lebar", "Wajah samping senyum lebar", "faceSideLebar"),
    proceduralAsset("aset-wajah-samping-semangat", "Wajah samping semangat", "faceSideSemangat"),
  ];

  // Rest pose standing in profile. Root at ground level; hip 350 above
  // root, thigh+shin 165+165 to the ankle, shoe sole ~43 below ankle.
  const bones: Bone[] = [
    { id: "bone-root", name: "Root", parentId: null, restX: 512, restY: 880, restRotation: 0, length: 60 },
    { id: "bone-pinggul", name: "Pinggul", parentId: "bone-root", restX: 0, restY: -350, restRotation: 0, length: 90 },
    { id: "bone-dada", name: "Dada", parentId: "bone-pinggul", restX: 6, restY: -165, restRotation: 3, length: 110 },
    { id: "bone-kepala", name: "Kepala", parentId: "bone-dada", restX: 18, restY: -145, restRotation: -3, length: 90 },
    { id: "bone-lengan-atas-jauh", name: "Lengan atas jauh", parentId: "bone-dada", restX: -14, restY: -112, restRotation: 7, length: 150 },
    { id: "bone-lengan-bawah-jauh", name: "Lengan bawah jauh", parentId: "bone-lengan-atas-jauh", restX: 0, restY: 150, restRotation: -10, length: 140 },
    { id: "bone-tangan-jauh", name: "Tangan jauh", parentId: "bone-lengan-bawah-jauh", restX: 0, restY: 140, restRotation: 0, length: 84 },
    { id: "bone-paha-jauh", name: "Paha jauh", parentId: "bone-pinggul", restX: -16, restY: 20, restRotation: 4, length: 165 },
    { id: "bone-betis-jauh", name: "Betis jauh", parentId: "bone-paha-jauh", restX: 0, restY: 165, restRotation: 6, length: 165 },
    { id: "bone-kaki-jauh", name: "Kaki jauh", parentId: "bone-betis-jauh", restX: 0, restY: 165, restRotation: -6, length: 70 },
    { id: "bone-paha-dekat", name: "Paha dekat", parentId: "bone-pinggul", restX: 6, restY: 20, restRotation: -3, length: 165 },
    { id: "bone-betis-dekat", name: "Betis dekat", parentId: "bone-paha-dekat", restX: 0, restY: 165, restRotation: 6, length: 165 },
    { id: "bone-kaki-dekat", name: "Kaki dekat", parentId: "bone-betis-dekat", restX: 0, restY: 165, restRotation: -3, length: 70 },
    { id: "bone-lengan-atas-dekat", name: "Lengan atas dekat", parentId: "bone-dada", restX: 8, restY: -112, restRotation: 4, length: 150 },
    { id: "bone-lengan-bawah-dekat", name: "Lengan bawah dekat", parentId: "bone-lengan-atas-dekat", restX: 0, restY: 150, restRotation: -12, length: 140 },
    { id: "bone-tangan-dekat", name: "Tangan dekat", parentId: "bone-lengan-bawah-dekat", restX: 0, restY: 140, restRotation: 0, length: 84 },
  ];

  const slot = (
    partial: Partial<Slot> & Pick<Slot, "id" | "name" | "boneId" | "z" | "attachment">,
  ): Slot => ({
    visible: true,
    locked: false,
    x: 0,
    y: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    pivotX: 0.5,
    pivotY: 0.5,
    ...partial,
  });

  // Draw order: far leg, far arm, torso, head, face, near leg, near arm.
  // Near stays in front after flipping because flip mirrors geometry,
  // not z-order.
  const slots: Slot[] = [
    slot({ id: "slot-paha-jauh", name: "Paha jauh", boneId: "bone-paha-jauh", z: 1, pivotY: 0.098, attachment: { kind: "sprite", assetId: "aset-samping-paha-jauh" } }),
    slot({ id: "slot-betis-jauh", name: "Betis jauh", boneId: "bone-betis-jauh", z: 2, pivotY: 0.098, attachment: { kind: "sprite", assetId: "aset-samping-betis-jauh" } }),
    slot({ id: "slot-kaki-jauh", name: "Kaki/sepatu jauh", boneId: "bone-kaki-jauh", z: 3, pivotX: 0.324, pivotY: 0.389, attachment: { kind: "sprite", assetId: "aset-samping-kaki-jauh" } }),
    slot({ id: "slot-lengan-atas-jauh", name: "Lengan atas jauh", boneId: "bone-lengan-atas-jauh", z: 4, pivotY: 0.105, attachment: { kind: "sprite", assetId: "aset-samping-lengan-atas-jauh" } }),
    slot({ id: "slot-lengan-bawah-jauh", name: "Lengan bawah jauh", boneId: "bone-lengan-bawah-jauh", z: 5, pivotY: 0.111, attachment: { kind: "sprite", assetId: "aset-samping-lengan-bawah-jauh" } }),
    slot({ id: "slot-tangan-jauh", name: "Tangan jauh (terbuka/kepalan)", boneId: "bone-tangan-jauh", z: 6, pivotX: 0.42, pivotY: 0.13, attachment: { kind: "sprite", assetId: "aset-samping-tangan-jauh" } }),
    slot({ id: "slot-badan-samping", name: "Badan samping", boneId: "bone-dada", z: 7, pivotX: 0.473, pivotY: 0.138, attachment: { kind: "sprite", assetId: "aset-samping-badan" } }),
    slot({ id: "slot-kepala-samping", name: "Kepala samping", boneId: "bone-kepala", z: 8, pivotX: 0.417, pivotY: 0.827, attachment: { kind: "sprite", assetId: "aset-samping-kepala" } }),
    slot({
      id: "slot-wajah-samping",
      name: "Wajah samping (frame per frame)",
      boneId: "bone-kepala",
      z: 9,
      pivotX: 0.417,
      pivotY: 0.827,
      attachment: {
        kind: "sequence",
        loop: true,
        frames: [
          { id: uid("frm"), assetId: "aset-wajah-samping-senyum", duration: 12 },
          { id: uid("frm"), assetId: "aset-wajah-samping-kedip", duration: 3 },
          { id: uid("frm"), assetId: "aset-wajah-samping-senyum", duration: 14 },
          { id: uid("frm"), assetId: "aset-wajah-samping-kedip", duration: 3 },
        ],
      },
    }),
    slot({ id: "slot-paha-dekat", name: "Paha dekat", boneId: "bone-paha-dekat", z: 10, pivotY: 0.098, attachment: { kind: "sprite", assetId: "aset-samping-paha-dekat" } }),
    slot({ id: "slot-betis-dekat", name: "Betis dekat", boneId: "bone-betis-dekat", z: 11, pivotY: 0.098, attachment: { kind: "sprite", assetId: "aset-samping-betis-dekat" } }),
    slot({ id: "slot-kaki-dekat", name: "Kaki/sepatu dekat", boneId: "bone-kaki-dekat", z: 12, pivotX: 0.324, pivotY: 0.389, attachment: { kind: "sprite", assetId: "aset-samping-kaki-dekat" } }),
    slot({ id: "slot-lengan-atas-dekat", name: "Lengan atas dekat", boneId: "bone-lengan-atas-dekat", z: 13, pivotY: 0.105, attachment: { kind: "sprite", assetId: "aset-samping-lengan-atas-dekat" } }),
    slot({ id: "slot-lengan-bawah-dekat", name: "Lengan bawah dekat", boneId: "bone-lengan-bawah-dekat", z: 14, pivotY: 0.111, attachment: { kind: "sprite", assetId: "aset-samping-lengan-bawah-dekat" } }),
    slot({ id: "slot-tangan-dekat", name: "Tangan dekat (terbuka/kepalan)", boneId: "bone-tangan-dekat", z: 15, pivotX: 0.42, pivotY: 0.13, attachment: { kind: "sprite", assetId: "aset-samping-tangan-dekat" } }),
  ];

  const bonesByRole: Partial<Record<BoneRole, Bone>> = {};
  for (const bone of bones) {
    const role = (Object.entries(BONE_ROLE_LABELS) as [BoneRole, string][]).find(
      ([, label]) => label === bone.name,
    )?.[0];
    if (role) {
      bonesByRole[role] = bone;
      bone.presetRoles = [role];
    }
  }
  const docDraft: ProjectDoc = {
    schemaVersion: 1, name, width, height, fps, background: null,
    assets, bones, slots, clips: [], activeClipId: "clip-samping-berjalan",
  };
  const clips = SIDE_PRESET_CLIPS.map((spec) =>
    buildPresetClip(spec, bonesByRole, {
      faceSlotId: "slot-wajah-samping",
      faceAssetIds: faceAssetIdsFor(docDraft, "samping"),
      handTargets: handSwapTargets(docDraft, bonesByRole),
    }),
  );

  const doc: ProjectDoc = {
    schemaVersion: 1,
    name,
    width,
    height,
    fps,
    background: null,
    assets,
    bones,
    slots,
    clips,
    activeClipId: "clip-samping-berjalan",
    flipX: false,
    facing: "kanan",
    sampleVersion: 4,
  };
  scaleSampleDoc(doc);
  for (const clip of clips) bakeSampleGait(doc, clip);
  refreshSampleArtwork(doc);
  return doc;
}

/** Move built-in samples to the bundled sheet without modifying imported art or bone tracks. */
export function refreshSampleArtwork(doc: ProjectDoc): boolean {
  if ((doc.sampleVersion ?? 0) >= 5) return false;
  const scale = Math.min(doc.width, doc.height) / 1024;
  const sideTorso = doc.slots.find((slot) => slot.id === "slot-badan-samping");
  const torso = sideTorso ?? doc.slots.find((slot) => slot.id === "slot-badan");
  const torsoAttachment = torso?.attachment;
  const torsoAsset = torsoAttachment?.kind === "sprite"
    ? doc.assets.find((asset) => asset.id === torsoAttachment.assetId) : undefined;
  for (const asset of doc.assets) {
    const id = asset.proceduralId;
    if (asset.kind === "procedural" && id && !isFantasyArtwork(id) && fantasyArtworkSize(id)) {
      asset.proceduralId = fantasyId(id);
    }
  }
  if (torso && torso.boneId === "bone-dada" && torsoAsset?.proceduralId === fantasyId(sideTorso ? "sideTorso" : "torso")) {
    if (sideTorso && sideTorso.y === 0 && sideTorso.scaleY === scale && sideTorso.pivotY === 0.138) {
      sideTorso.y = -94 * scale;
      sideTorso.scaleY = 1.19 * scale;
    } else if (!sideTorso && torso.y === 44 * scale && torso.scaleY === scale && torso.pivotY === 0.5) {
      torso.y = 25 * scale;
      torso.scaleY = 1.14 * scale;
    }
    const back = doc.slots.reduce((lowest, slot) => Math.min(lowest, slot.z), 0);
    const accessories = [
      { part: "cape", name: "Jubah", z: back - 2, x: sideTorso ? -36 : 0, y: sideTorso ? -109 : -101, pivotX: 0.56, pivotY: 0.07, rotation: sideTorso ? 9 : 0, widthScale: 1 },
      { part: "sword", name: "Pedang dekoratif", z: back - 1, x: -65, y: sideTorso ? -81 : -72, pivotX: 0.5, pivotY: 0.28, rotation: -29, widthScale: 1 },
      { part: "mantle", name: "Kerah jubah", z: torso.z + 0.25, x: sideTorso ? 5 : 0, y: sideTorso ? -111 : -112, pivotX: 0.5, pivotY: 0.26, rotation: 0, widthScale: sideTorso ? 1 : 1.23 },
    ];
    for (const accessory of accessories) {
      const assetId = `aset-fantasi-${accessory.part}`;
      const slotId = `slot-fantasi-${accessory.part}`;
      if (doc.assets.some((asset) => asset.id === assetId) || doc.slots.some((slot) => slot.id === slotId)) continue;
      doc.assets.push({
        ...fantasyArtworkSize(accessory.part)!,
        id: assetId, name: accessory.name, kind: "procedural", proceduralId: fantasyId(accessory.part),
      });
      doc.slots.push({
        id: slotId, name: accessory.name, boneId: torso.boneId,
        visible: true, locked: false, z: accessory.z, x: accessory.x * scale, y: accessory.y * scale,
        rotation: accessory.rotation, scaleX: scale * accessory.widthScale, scaleY: scale, opacity: 1, pivotX: accessory.pivotX, pivotY: accessory.pivotY,
        attachment: { kind: "sprite", assetId },
      });
    }
  }
  doc.sampleVersion = 5;
  return true;
}

/** Refresh only bone tracks that still match the previous built-in motion. */
export function refreshSampleGaits(doc: ProjectDoc): boolean {
  const { roles } = matchBoneRoles(doc);
  const scale = Math.min(doc.width, doc.height) / 1024;
  const same = (a: number, b: number) => Math.abs(a - b) < 1e-7;
  let changed = false;
  for (const clip of doc.clips) {
    if (!sampleGaitKind(clip) || !clip.loop || clip.ikTracks?.length || clip.slotTracks?.length || clip.meshTracks?.length) continue;
    const spec = SIDE_PRESET_CLIPS.find((candidate) => candidate.id === clip.id);
    if (!spec || clip.duration !== spec.duration) continue;
    const entries = Object.entries(spec.tracks) as [BoneRole, NonNullable<(typeof spec.tracks)[BoneRole]>][];
    if (entries.length !== clip.tracks.length) continue;
    const unedited = entries.every(([role, keys]) => {
      const bone = roles[role];
      if (!bone) return false;
      const track = clip.tracks.find((item) => item.boneId === bone.id);
      return track?.keys.length === keys.length && keys.every(([frame, dx, dy, rotation, interp], i) => {
        const actual = track.keys[i]!;
        return actual.frame === frame && actual.interp === (interp ?? "smooth")
          && same(actual.x, bone.restX + dx * scale) && same(actual.y, bone.restY + dy * scale)
          && same(actual.rotation, bone.restRotation + rotation);
      });
    });
    if (!unedited) continue;
    const original = clip.tracks;
    bakeSampleGait(doc, clip);
    changed ||= original !== clip.tracks;
  }
  return changed;
}
