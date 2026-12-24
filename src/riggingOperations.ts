import { boneFKWorldPoses, restBoneWorldPoses, rotatePoint, type WorldPose } from "./animationEvaluator";
import { cloneDoc, wouldCycle, type Bone, type Clip, type Keyframe, type ProjectDoc } from "./model";

const MAX_BAKED_CLIP_DURATION = 1200;

export class IKHierarchyError extends Error {}

function validateDurations(doc: ProjectDoc): void {
  for (const clip of doc.clips) {
    if (!Number.isInteger(clip.duration) || clip.duration < 1) {
      throw new Error(`Clip "${clip.name}" must have a positive integer duration.`);
    }
    if (clip.duration > MAX_BAKED_CLIP_DURATION) {
      throw new Error(`Clip "${clip.name}" exceeds the 1200-frame rigging-operation limit.`);
    }
  }
}

function requireBone(doc: ProjectDoc, boneId: string, role: string): Bone {
  const bone = doc.bones.find((candidate) => candidate.id === boneId);
  if (!bone) throw new Error(`Unknown ${role} bone: ${boneId}`);
  return bone;
}

function localFromWorld(world: WorldPose, parent: WorldPose | undefined): WorldPose {
  if (!parent) return { x: world.x, y: world.y, rotation: world.rotation };
  const offset = rotatePoint(world.x - parent.x, world.y - parent.y, -parent.rotation);
  return {
    x: offset.x,
    y: offset.y,
    rotation: world.rotation - parent.rotation,
  };
}

function freshId(base: string, occupied: Set<string>): string {
  let candidate = base;
  let suffix = 1;
  while (occupied.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  occupied.add(candidate);
  return candidate;
}

function setBakedTrack(clip: Clip, boneId: string, poses: WorldPose[]): void {
  const occupiedKeyIds = new Set<string>();
  for (const marker of clip.markers) occupiedKeyIds.add(marker.id);
  for (const key of clip.cameraKeys ?? []) occupiedKeyIds.add(key.id);
  for (const track of clip.tracks) {
    if (track.boneId !== boneId) for (const key of track.keys) occupiedKeyIds.add(key.id);
  }
  for (const track of clip.slotTracks ?? []) {
    for (const key of track.keys) occupiedKeyIds.add(key.id);
  }
  for (const track of clip.meshTracks ?? []) {
    for (const key of track.keys) occupiedKeyIds.add(key.id);
  }
  for (const track of clip.ikTracks ?? []) {
    for (const key of track.keys) occupiedKeyIds.add(key.id);
  }
  const keys: Keyframe[] = poses.map((pose, frame) => ({
    id: freshId(`key-${boneId}-${clip.id}-${frame}`, occupiedKeyIds),
    frame,
    x: pose.x,
    y: pose.y,
    rotation: pose.rotation,
    interp: "linear",
  }));
  const firstIndex = clip.tracks.findIndex((track) => track.boneId === boneId);
  clip.tracks = clip.tracks.filter((track) => track.boneId !== boneId);
  const track = { boneId, keys };
  if (firstIndex < 0) clip.tracks.push(track);
  else clip.tracks.splice(Math.min(firstIndex, clip.tracks.length), 0, track);
}

function captureReparentSamples(
  doc: ProjectDoc,
  clip: Clip,
  boneId: string,
  parentId: string | null,
): WorldPose[] {
  const localPoses: WorldPose[] = [];
  for (let frame = 0; frame < clip.duration; frame += 1) {
    const poses = boneFKWorldPoses(doc, clip, frame);
    const world = poses.get(boneId);
    if (!world) throw new Error(`Unable to evaluate bone pose: ${boneId}`);
    const parent = parentId === null ? undefined : poses.get(parentId);
    if (parentId !== null && !parent) throw new Error(`Unable to evaluate parent pose: ${parentId}`);
    localPoses.push(localFromWorld(world, parent));
  }
  return localPoses;
}


/** Reparents a bone while preserving its rest and integer-frame FK world poses. */
export function reparentBonePreservingMotion(
  doc: ProjectDoc,
  boneId: string,
  newParentId: string | null,
): ProjectDoc {
  const result = reparentBone(doc, boneId, newParentId, false);
  if (!result) throw new Error("Reparenting would create a bone hierarchy cycle.");
  return result;
}

/** Same FK-preserving operation, for a mutable preset draft; false on a cycle. */
export function reparentBoneInPlacePreservingMotion(
  doc: ProjectDoc,
  boneId: string,
  newParentId: string,
): boolean {
  return reparentBone(doc, boneId, newParentId, true) !== null;
}

function reparentBone(
  doc: ProjectDoc,
  boneId: string,
  newParentId: string | null,
  inPlace: boolean,
): ProjectDoc | null {
  validateDurations(doc);
  const bone = requireBone(doc, boneId, "target");
  if (newParentId !== null) requireBone(doc, newParentId, "new parent");
  if (bone.parentId === newParentId) return inPlace ? doc : cloneDoc(doc);
  const blockingClip = doc.clips.find((clip) => clip.ikTracks?.some(
    (track) => track.lowerBoneId === boneId && track.upperBoneId !== newParentId,
  ));
  if (blockingClip) {
    throw new IKHierarchyError(`Hapus constraint IK untuk tulang "${bone.name}" di clip "${blockingClip.name}" sebelum mengganti induknya.`);
  }
  if (wouldCycle(doc, boneId, newParentId)) return null;

  const restPoses = restBoneWorldPoses(doc);
  const restWorld = restPoses.get(boneId);
  if (!restWorld) throw new Error(`Unable to evaluate rest pose: ${boneId}`);
  const restParent = newParentId === null ? undefined : restPoses.get(newParentId);
  if (newParentId !== null && !restParent) throw new Error(`Unable to evaluate rest parent pose: ${newParentId}`);
  const restLocal = localFromWorld(restWorld, restParent);

  const bakedByClip = doc.clips.map((clip) => captureReparentSamples(doc, clip, boneId, newParentId));
  const result = inPlace ? doc : cloneDoc(doc);
  const outputBone = inPlace ? bone : requireBone(result, boneId, "target");
  outputBone.parentId = newParentId;
  outputBone.restX = restLocal.x;
  outputBone.restY = restLocal.y;
  outputBone.restRotation = restLocal.rotation;
  result.clips.forEach((clip, i) => setBakedTrack(clip, boneId, bakedByClip[i]!));
  return result;
}

interface ChildSamples {
  boneId: string;
  localByClip: Map<Clip, WorldPose[]>;
  restLocal: WorldPose;
}

/**
 * Deletes a bone while preserving descendant FK motion. Direct children are
 * reparented to the deleted bone's parent and receive linear baked keys. If
 * a slot or its mesh weights use the bone, a zero-length anchor inherits
 * its original motion and is returned as `replacementBoneId`.
 */
export function deleteBonePreservingMotion(
  doc: ProjectDoc,
  boneId: string,
): { doc: ProjectDoc; replacementBoneId?: string } {
  validateDurations(doc);
  const bone = requireBone(doc, boneId, "target");
  for (const clip of doc.clips) {
    for (const track of clip.ikTracks ?? []) {
      if (track.lowerBoneId !== boneId && track.upperBoneId !== boneId) continue;
      const lowerBone = requireBone(doc, track.lowerBoneId, "lower");
      throw new IKHierarchyError(`Hapus constraint IK pada tulang "${lowerBone.name}" di clip "${clip.name}" sebelum menghapus tulang "${bone.name}".`);
    }
  }
  const childBones = doc.bones.filter((candidate) => candidate.parentId === boneId);
  const restPoses = restBoneWorldPoses(doc);
  const replacementParentRest = bone.parentId === null ? undefined : restPoses.get(bone.parentId);
  if (bone.parentId !== null && !replacementParentRest) {
    throw new Error(`Unable to evaluate deleted bone's parent pose: ${bone.parentId}`);
  }
  const children: ChildSamples[] = childBones.map((child) => {
    const childWorld = restPoses.get(child.id);
    if (!childWorld) throw new Error(`Unable to evaluate rest pose: ${child.id}`);
    return {
      boneId: child.id,
      restLocal: localFromWorld(childWorld, replacementParentRest),
      localByClip: new Map(),
    };
  });

  for (const clip of children.length ? doc.clips : []) {
    for (const child of children) child.localByClip.set(clip, []);
    for (let frame = 0; frame < clip.duration; frame += 1) {
      const poses = boneFKWorldPoses(doc, clip, frame);
      const parent = bone.parentId === null ? undefined : poses.get(bone.parentId);
      if (bone.parentId !== null && !parent) {
        throw new Error(`Unable to evaluate deleted bone's parent pose: ${bone.parentId}`);
      }
      for (const child of children) {
        const world = poses.get(child.boneId);
        if (!world) throw new Error(`Unable to evaluate bone pose: ${child.boneId}`);
        child.localByClip.get(clip)?.push(localFromWorld(world, parent));
      }
    }
  }

  const result = cloneDoc(doc);
  let replacementBoneId: string | undefined;
  if (result.slots.some(({ boneId: ownerId, attachment }) =>
    ownerId === boneId ||
    (attachment.kind === "mesh" &&
      attachment.vertices.some((vertex) => vertex.weights.some((weight) => weight.boneId === boneId))),
  )) {
    const occupiedIds = new Set<string>();
    for (const items of [result.bones, result.slots, result.assets, result.clips, result.artworkSources ?? []]) {
      for (const { id } of items) occupiedIds.add(id);
    }
    replacementBoneId = freshId(`${boneId}-slot-anchor`, occupiedIds);
    const anchor: Bone = {
      id: replacementBoneId,
      name: `${bone.name} (slot anchor)`,
      parentId: bone.parentId,
      restX: bone.restX,
      restY: bone.restY,
      restRotation: bone.restRotation,
      length: 0,
    };
    result.bones.push(anchor);
    for (const slot of result.slots) {
      if (slot.boneId === boneId) slot.boneId = anchor.id;
      if (slot.attachment.kind !== "mesh") continue;
      for (const vertex of slot.attachment.vertices) {
        for (const weight of vertex.weights) {
          if (weight.boneId === boneId) weight.boneId = anchor.id;
        }
      }
    }
    // The anchor has the original parent and local rest pose, so moving the
    // track to it preserves interpolation as well as the integer-frame poses.
    for (const clip of result.clips) {
      const track = clip.tracks.find((candidate) => candidate.boneId === boneId);
      if (track) track.boneId = anchor.id;
    }
  }

  for (const child of children) {
    const outputChild = requireBone(result, child.boneId, "child");
    outputChild.parentId = bone.parentId;
    outputChild.restX = child.restLocal.x;
    outputChild.restY = child.restLocal.y;
    outputChild.restRotation = child.restLocal.rotation;
    for (const [clipIndex, clip] of result.clips.entries()) {
      const sourceClip = doc.clips[clipIndex];
      const baked = sourceClip ? child.localByClip.get(sourceClip) : undefined;
      if (baked) setBakedTrack(clip, child.boneId, baked);
    }
  }
  result.bones = result.bones.filter((candidate) => candidate.id !== boneId);
  if (replacementBoneId === undefined) {
    for (const clip of result.clips) clip.tracks = clip.tracks.filter((track) => track.boneId !== boneId);
  }

  return replacementBoneId === undefined ? { doc: result } : { doc: result, replacementBoneId };
}
