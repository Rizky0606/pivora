import { restBoneWorldPoses, rotatePoint, type WorldPose } from "./animationEvaluator";
import {
  activeClip, uid,
  type Asset, type Attachment, type Bone, type Clip, type IKPoint,
  type ProjectDoc, type SeqFrame, type Slot,
} from "./model";
import { parseProjectDoc } from "./projectValidation";

type AllocateId = (prefix: string) => string;

type ActorPlacement = {
  name: string;
  x: number;
  y: number;
  layer: "front" | "back";
};

type RigMap = {
  bone: (id: string) => string;
  slot: (id: string) => string;
  asset: (id: string) => string;
  bonePose?: (id: string, pose: WorldPose) => WorldPose;
  slotPose?: (id: string, pose: WorldPose) => WorldPose;
  mesh?: (id: string) => void;
  sequence?: (id: string) => void;
  ikPoint: (id: string, point: IKPoint) => IKPoint;
};

function byId<T extends { id: string }>(items: readonly T[]): Map<string, T> {
  return new Map(items.map((item) => [item.id, item]));
}

function requireEntry<T>(map: ReadonlyMap<string, T>, id: string): T {
  const value = map.get(id);
  if (value === undefined) throw new Error(`Referensi rig “${id}” tidak ditemukan.`);
  return value;
}

function requireSameFps(destination: ProjectDoc, source: ProjectDoc): void {
  if (destination.fps !== source.fps) {
    throw new Error(`FPS harus sama: proyek ini ${destination.fps} FPS, arsip ${source.fps} FPS.`);
  }
}

function allocateIds(destination: ProjectDoc, source: ProjectDoc): AllocateId {
  const used = new Set<string>();
  const take = ({ id }: { id: string }) => used.add(id);
  for (const doc of [destination, source]) {
    doc.bones.forEach(take);
    doc.assets.forEach(take);
    doc.audioAssets?.forEach(take);
    doc.artworkSources?.forEach(take);
    for (const slot of doc.slots) {
      take(slot);
      if (slot.attachment.kind === "sequence") slot.attachment.frames.forEach(take);
    }
    for (const clip of doc.clips) {
      take(clip);
      clip.markers.forEach(take);
      clip.cameraKeys?.forEach(take);
      for (const group of [clip.tracks, clip.slotTracks, clip.meshTracks, clip.ikTracks]) {
        group?.forEach((track) => track.keys.forEach(take));
      }
      if (clip.sequenceOverrides) Object.values(clip.sequenceOverrides).forEach((frames) => frames.forEach(take));
    }
  }
  return (prefix) => {
    let id: string;
    do { id = uid(prefix); } while (used.has(id));
    used.add(id);
    return id;
  };
}

function distinctName(base: string, names: Set<string>): string {
  let name = base;
  for (let i = 2; names.has(name); i += 1) name = `${base} (${i})`;
  names.add(name);
  return name;
}

function copyFrames(frames: SeqFrame[], asset: RigMap["asset"], id: AllocateId): SeqFrame[] {
  return frames.map((frame) => ({ ...frame, id: id("frame"), assetId: asset(frame.assetId) }));
}

function copyRigTracks(clip: Clip, rig: RigMap, id: AllocateId) {
  const tracks = clip.tracks.map((track) => ({
    boneId: rig.bone(track.boneId),
    keys: track.keys.map((key) => ({ ...key, ...rig.bonePose?.(track.boneId, key), id: id("key") })),
  }));
  const slotTracks = clip.slotTracks?.map((track) => ({
    slotId: rig.slot(track.slotId),
    keys: track.keys.map((key) => ({ ...key, ...rig.slotPose?.(track.slotId, key), id: id("key") })),
  }));
  const meshTracks = clip.meshTracks?.map((track) => {
    rig.mesh?.(track.slotId);
    return {
      slotId: rig.slot(track.slotId),
      keys: track.keys.map((key) => ({ ...key, id: id("key"), offsets: key.offsets.map((p) => ({ ...p })) })),
    };
  });
  const ikTracks = clip.ikTracks?.map((track) => ({
    lowerBoneId: rig.bone(track.lowerBoneId),
    upperBoneId: rig.bone(track.upperBoneId),
    ...(track.lowerLimit && { lowerLimit: { ...track.lowerLimit } }),
    ...(track.upperLimit && { upperLimit: { ...track.upperLimit } }),
    keys: track.keys.map((key) => ({
      ...key,
      id: id("key"),
      target: rig.ikPoint(track.upperBoneId, key.target),
      pole: key.pole && rig.ikPoint(track.upperBoneId, key.pole),
    })),
  }));
  const sequenceOverrides = clip.sequenceOverrides && Object.fromEntries(Object.entries(clip.sequenceOverrides)
    .map(([slotId, frames]) => {
      rig.sequence?.(slotId);
      return [rig.slot(slotId), copyFrames(frames, rig.asset, id)] as const;
    }));
  const attachmentSwaps = clip.attachmentSwaps && Object.fromEntries(Object.entries(clip.attachmentSwaps)
    .map(([slotId, swaps]) => [rig.slot(slotId), swaps.map((swap) => ({ ...swap, assetId: rig.asset(swap.assetId) }))] as const));
  return { tracks, slotTracks, meshTracks, ikTracks, sequenceOverrides, attachmentSwaps };
}

// Include the base exposures and active clip images, then follow registration dependencies.
function actorArtwork(source: ProjectDoc, clip: Clip) {
  const assets = byId(source.assets);
  const sources = byId(source.artworkSources ?? []);
  const neededAssets = new Set<Asset>();
  const neededSources = new Set<NonNullable<ProjectDoc["artworkSources"]>[number]>();
  const addAsset = (id: string) => {
    const asset = requireEntry(assets, id);
    if (neededAssets.has(asset)) return;
    neededAssets.add(asset);
    if (asset.slice) addSource(asset.slice.sourceId);
  };
  const addSource = (id: string) => {
    const artwork = requireEntry(sources, id);
    if (neededSources.has(artwork)) return;
    neededSources.add(artwork);
    addAsset(artwork.assetId);
  };
  const addFrames = (frames: SeqFrame[]) => frames.forEach((frame) => addAsset(frame.assetId));
  for (const slot of source.slots) {
    if (slot.sourceId !== undefined) addSource(slot.sourceId);
    if (slot.attachment.kind === "sequence") addFrames(slot.attachment.frames);
    else addAsset(slot.attachment.assetId);
  }
  if (clip.sequenceOverrides) Object.values(clip.sequenceOverrides).forEach(addFrames);
  if (clip.attachmentSwaps) {
    for (const swaps of Object.values(clip.attachmentSwaps)) swaps.forEach((swap) => addAsset(swap.assetId));
  }
  return { assets: [...neededAssets], sources: [...neededSources] };
}

function layerSlots(existing: Slot[], imported: Slot[], layer: ActorPlacement["layer"]): Slot[] {
  if (!imported.length) return existing;
  const order = (a: Slot, b: Slot) => a.z - b.z;
  const front = layer === "front";
  imported.sort(order);
  let edge = existing[0]?.z ?? -1;
  for (const slot of existing) edge = front ? Math.max(edge, slot.z) : Math.min(edge, slot.z);
  if (Math.abs(edge) > Number.MAX_SAFE_INTEGER - imported.length - 1) {
    const ordered = [...existing].sort(order);
    const layers = front ? [...ordered, ...imported] : [...imported, ...ordered];
    return layers.map((slot, z) => ({ ...slot, z }));
  }
  const start = front ? edge + 1 : edge - imported.length;
  imported.forEach((slot, i) => { slot.z = start + i; });
  return [...existing, ...imported];
}

/** Build and validate a cast import without editing either document. */
export function planActorImport(destination: ProjectDoc, source: ProjectDoc, placement: ActorPlacement) {
  requireSameFps(destination, source);
  if (!source.bones.length && !source.slots.length) throw new Error("Arsip tidak berisi rig atau slot karakter.");
  const name = placement.name.trim();
  if (!name || !Number.isFinite(placement.x) || !Number.isFinite(placement.y)) {
    throw new Error("Isi nama dan pergeseran karakter yang valid.");
  }
  const sourceClip = activeClip(source);
  const destinationClip = activeClip(destination);
  const duration = Math.max(destinationClip.duration, sourceClip.duration);
  if (duration > 960) throw new Error("Durasi adegan tidak boleh melebihi 960 frame.");

  const id = allocateIds(destination, source);
  const actorName = distinctName(name, new Set([...destination.bones, ...source.bones].map((bone) => bone.name)));
  const actor: Bone = {
    id: id("bone"), name: actorName, parentId: null, restX: placement.x, restY: placement.y, restRotation: 0, length: 0,
  };
  const artwork = actorArtwork(source, sourceClip);
  const mapIds = (items: { id: string }[], prefix: string) => new Map(items.map((item) => [item.id, id(prefix)]));
  const bones = mapIds(source.bones, "bone");
  const slots = mapIds(source.slots, "slot");
  const assets = mapIds(artwork.assets, "asset");
  const sources = mapIds(artwork.sources, "source");
  const rig: RigMap = {
    bone: (oldId) => requireEntry(bones, oldId),
    slot: (oldId) => requireEntry(slots, oldId),
    asset: (oldId) => requireEntry(assets, oldId),
    ikPoint: (_, p) => ({ x: p.x + placement.x, y: p.y + placement.y }),
  };
  const copyAttachment = (attachment: Attachment): Attachment => {
    if (attachment.kind === "sequence") return { ...attachment, frames: copyFrames(attachment.frames, rig.asset, id) };
    if (attachment.kind === "sprite") return { ...attachment, assetId: rig.asset(attachment.assetId) };
    return {
      ...attachment,
      assetId: rig.asset(attachment.assetId),
      triangles: attachment.triangles.map(([a, b, c]) => [a, b, c]),
      vertices: attachment.vertices.map((vertex) => ({
        ...vertex, weights: vertex.weights.map((weight) => ({ ...weight, boneId: rig.bone(weight.boneId) })),
      })),
    };
  };
  const importedBones = source.bones.map((bone) => ({
    ...bone,
    id: rig.bone(bone.id),
    parentId: bone.parentId === null ? actor.id : rig.bone(bone.parentId),
    ...(bone.presetRoles && { presetRoles: [...bone.presetRoles] }),
  }));
  const importedSlots = source.slots.map((slot) => ({
    ...slot,
    id: rig.slot(slot.id),
    boneId: slot.boneId === null ? actor.id : rig.bone(slot.boneId),
    attachment: copyAttachment(slot.attachment),
    ...(slot.sourceId !== undefined && { sourceId: requireEntry(sources, slot.sourceId) }),
  }));
  const importedAssets = artwork.assets.map((asset) => ({
    ...asset,
    id: rig.asset(asset.id),
    ...(asset.slice && { slice: { ...structuredClone(asset.slice), sourceId: requireEntry(sources, asset.slice.sourceId) } }),
  }));
  const importedSources = artwork.sources.map((art) => ({
    ...art,
    id: requireEntry(sources, art.id),
    assetId: rig.asset(art.assetId),
    x: art.x + placement.x,
    y: art.y + placement.y,
  }));
  const motion = copyRigTracks(sourceClip, rig, id);
  const mergedClip: Clip = {
    ...destinationClip,
    duration,
    tracks: [...destinationClip.tracks, ...motion.tracks],
    ...(motion.slotTracks?.length && { slotTracks: [...(destinationClip.slotTracks ?? []), ...motion.slotTracks] }),
    ...(motion.meshTracks?.length && { meshTracks: [...(destinationClip.meshTracks ?? []), ...motion.meshTracks] }),
    ...(motion.ikTracks?.length && { ikTracks: [...(destinationClip.ikTracks ?? []), ...motion.ikTracks] }),
    ...(motion.sequenceOverrides && { sequenceOverrides: { ...destinationClip.sequenceOverrides, ...motion.sequenceOverrides } }),
    ...(motion.attachmentSwaps && { attachmentSwaps: { ...destinationClip.attachmentSwaps, ...motion.attachmentSwaps } }),
  };
  const doc = parseProjectDoc({
    ...destination,
    assets: [...destination.assets, ...importedAssets],
    bones: [...destination.bones, actor, ...importedBones],
    slots: layerSlots(destination.slots, importedSlots, placement.layer),
    clips: destination.clips.map((clip) => clip.id === mergedClip.id ? mergedClip : clip),
    ...(importedSources.length && { artworkSources: [...(destination.artworkSources ?? []), ...importedSources] }),
  });
  return { doc, actorName, importedAssets };
}

function nameIndex<T extends { name: string }>(items: readonly T[]): Map<string, T | null> {
  const map = new Map<string, T | null>();
  for (const item of items) map.set(item.name, map.has(item.name) ? null : item);
  return map;
}

function matchNamed<T extends { name: string }>(
  item: T, source: Map<string, T | null>, destination: Map<string, T | null>, label: string,
): T {
  if (source.get(item.name) === null || destination.get(item.name) === null) {
    throw new Error(`${label} “${item.name}” tidak unik pada rig asal atau tujuan.`);
  }
  const target = destination.get(item.name);
  if (!target) throw new Error(`${label} “${item.name}” tidak ditemukan pada rig tujuan.`);
  return target;
}

function matchLibraryRig(destination: ProjectDoc, source: ProjectDoc): RigMap {
  const sourceBones = byId(source.bones);
  const sourceBoneNames = nameIndex(source.bones);
  const destinationBoneNames = nameIndex(destination.bones);
  const sourceSlots = byId(source.slots);
  const sourceSlotNames = nameIndex(source.slots);
  const destinationSlotNames = nameIndex(destination.slots);
  const sourceAssets = byId(source.assets);
  const sourceAssetNames = nameIndex(source.assets);
  const destinationAssetNames = nameIndex(destination.assets);
  const bones = new Map<string, Bone>();
  const slots = new Map<string, Slot>();
  const assets = new Map<string, string>();
  const meshSlots = new Set<string>();
  let restPoses: { source: Map<string, WorldPose>; destination: Map<string, WorldPose> } | undefined;

  const mapBone = (id: string): Bone => {
    let current: string | null = id;
    const chain: [Bone, Bone][] = [];
    while (current !== null && !bones.has(current)) {
      const bone: Bone = requireEntry(sourceBones, current);
      const target = matchNamed(bone, sourceBoneNames, destinationBoneNames, "Tulang");
      chain.push([bone, target]);
      current = bone.parentId;
    }
    let parentId = current === null ? null : requireEntry(bones, current).id;
    for (const [bone, target] of chain.reverse()) {
      if (parentId !== target.parentId) throw new Error(`Hierarki tulang “${bone.name}” tidak cocok.`);
      bones.set(bone.id, target);
      parentId = target.id;
    }
    return requireEntry(bones, id);
  };
  const mapSlot = (id: string): Slot => {
    const cached = slots.get(id);
    if (cached) return cached;
    const slot = requireEntry(sourceSlots, id);
    const target = matchNamed(slot, sourceSlotNames, destinationSlotNames, "Slot");
    if (target.boneId !== (slot.boneId === null ? null : mapBone(slot.boneId).id)) {
      throw new Error(`Tulang pengikat slot “${slot.name}” tidak cocok.`);
    }
    if (target.attachment.kind !== slot.attachment.kind) throw new Error(`Jenis attachment slot “${slot.name}” tidak cocok.`);
    slots.set(id, target);
    return target;
  };
  return {
    bone: (id) => mapBone(id).id,
    slot: (id) => mapSlot(id).id,
    asset: (id) => {
      const cached = assets.get(id);
      if (cached !== undefined) return cached;
      const asset = requireEntry(sourceAssets, id);
      const target = matchNamed(asset, sourceAssetNames, destinationAssetNames, "Gambar");
      if (target.kind !== asset.kind || target.width !== asset.width || target.height !== asset.height
        || (asset.kind === "procedural" && target.proceduralId !== asset.proceduralId)) {
        throw new Error(`Jenis atau ukuran gambar “${asset.name}” tidak cocok.`);
      }
      assets.set(id, target.id);
      return target.id;
    },
    bonePose: (id, key) => {
      const sourceBone = requireEntry(sourceBones, id);
      const target = mapBone(id);
      return {
        x: key.x + (target.restX - sourceBone.restX),
        y: key.y + (target.restY - sourceBone.restY),
        rotation: key.rotation + (target.restRotation - sourceBone.restRotation),
      };
    },
    slotPose: (id, key) => {
      const sourceSlot = requireEntry(sourceSlots, id);
      const target = mapSlot(id);
      return {
        x: key.x + (target.x - sourceSlot.x),
        y: key.y + (target.y - sourceSlot.y),
        rotation: key.rotation + (target.rotation - sourceSlot.rotation),
      };
    },
    mesh: (id) => {
      if (meshSlots.has(id)) return;
      const slot = requireEntry(sourceSlots, id);
      const from = slot.attachment;
      const to = mapSlot(id).attachment;
      if (from.kind !== "mesh" || to.kind !== "mesh"
        || from.vertices.length !== to.vertices.length || from.triangles.length !== to.triangles.length
        || from.vertices.some(({ x, y, u, v }, i) => {
          const vertex = to.vertices[i]!;
          return x !== vertex.x || y !== vertex.y || u !== vertex.u || v !== vertex.v;
        })
        || from.triangles.some((triangle, i) => triangle.some((index, j) => index !== to.triangles[i]![j]))) {
        throw new Error(`Susunan vertex atau segitiga mesh “${slot.name}” tidak cocok.`);
      }
      meshSlots.add(id);
    },
    sequence: (id) => {
      const slot = requireEntry(sourceSlots, id);
      const from = slot.attachment;
      const to = mapSlot(id).attachment;
      if (from.kind !== "sequence" || to.kind !== "sequence" || from.loop !== to.loop) {
        throw new Error(`Pengulangan sequence slot “${slot.name}” tidak cocok.`);
      }
    },
    ikPoint: (id, point) => {
      restPoses ??= { source: restBoneWorldPoses(source), destination: restBoneWorldPoses(destination) };
      const from = requireEntry(restPoses.source, id);
      const to = requireEntry(restPoses.destination, mapBone(id).id);
      const offset = rotatePoint(point.x - from.x, point.y - from.y, to.rotation - from.rotation);
      return { x: to.x + offset.x, y: to.y + offset.y };
    },
  };
}

/** Append validated rig animations, leaving the active clip and rig untouched. */
export function importLibraryClips(destination: ProjectDoc, source: ProjectDoc, selectedIds: ReadonlySet<string>): ProjectDoc {
  requireSameFps(destination, source);
  if (!selectedIds.size) throw new Error("Pilih setidaknya satu klip.");
  const selected = source.clips.filter((clip) => selectedIds.has(clip.id));
  if (selected.length !== selectedIds.size) throw new Error("Klip terpilih tidak ditemukan dalam pustaka.");

  const id = allocateIds(destination, source);
  const names = new Set(destination.clips.map((clip) => clip.name));
  const rig = matchLibraryRig(destination, source);
  const clips = [...destination.clips];
  for (const clip of selected) {
    try {
      clips.push({
        ...copyRigTracks(clip, rig, id),
        id: id("clip"),
        name: distinctName(clip.name, names),
        duration: clip.duration,
        loop: clip.loop,
        markers: clip.markers.map((marker) => ({ ...marker, id: id("marker") })),
      });
    } catch (error) {
      throw new Error(`Klip “${clip.name}” tidak kompatibel: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return parseProjectDoc({ ...destination, clips });
}
