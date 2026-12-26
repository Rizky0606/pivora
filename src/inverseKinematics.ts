import { boneLocalAt, boneWorldPoses, rotatePoint, sampleIKTarget, type WorldPose } from "./animationEvaluator";
import { cloneDoc, uid, type Clip, type IKConstraintTrack, type IKTargetKeyframe, type Keyframe, type ProjectDoc } from "./model";
import { solveTwoBoneIK, type TwoBoneIKInput } from "./twoBoneSolver";

export interface TwoBoneIKChain extends TwoBoneIKInput {
  upperBoneId: string;
  lowerBoneId: string;
  tip: { x: number; y: number };
}

/** Resolve a selected lower bone as a two-segment chain in its active pose. */
export function resolveTwoBoneIKChain(
  doc: ProjectDoc,
  clip: Clip,
  frame: number,
  lowerBoneId: string,
  poses?: Map<string, WorldPose>,
): TwoBoneIKChain | null {
  const boneById = new Map(doc.bones.map((bone) => [bone.id, bone]));
  const lower = boneById.get(lowerBoneId);
  const upper = lower?.parentId ? boneById.get(lower.parentId) : undefined;
  if (!lower || !upper || !Number.isFinite(lower.length) || lower.length <= 0) return null;
  if (clip.ikTracks?.some((track) => track.lowerBoneId !== lower.id &&
    (track.upperBoneId === upper.id || track.upperBoneId === lower.id || track.lowerBoneId === upper.id))) return null;
  const ancestors = new Set<string>();
  let ancestorId = upper.parentId;
  while (ancestorId) {
    if (ancestorId === lower.id || ancestors.has(ancestorId)) return null;
    ancestors.add(ancestorId);
    const ancestor = boneById.get(ancestorId);
    if (!ancestor) return null;
    ancestorId = ancestor.parentId;
  }

  poses ??= boneWorldPoses(doc, clip, frame);
  const root = poses.get(upper.id);
  const elbow = poses.get(lower.id);
  if (!root || !elbow) return null;
  const lowerLocal = boneLocalAt(doc, clip, lower, frame);
  const parentRotation = upper.parentId
    ? poses.get(upper.parentId)?.rotation ?? 0
    : 0;
  if (Math.hypot(lowerLocal.x, lowerLocal.y) <= 1e-7) return null;
  const tipOffset = rotatePoint(0, lower.length, elbow.rotation);
  return {
    upperBoneId: upper.id,
    lowerBoneId: lower.id,
    root,
    parentRotation,
    childOffset: { x: lowerLocal.x, y: lowerLocal.y },
    childLength: lower.length,
    currentElbow: { x: elbow.x, y: elbow.y },
    target: { x: elbow.x + tipOffset.x, y: elbow.y + tipOffset.y },
    tip: { x: elbow.x + tipOffset.x, y: elbow.y + tipOffset.y },
  };
}

/** Insert a target key without aliasing the sampled target or pole. */
export function ensureIKTargetKey(track: IKConstraintTrack, clip: Clip, frame: number): IKTargetKeyframe {
  let left: IKTargetKeyframe | undefined;
  let first = track.keys[0]!;
  let last = first;
  for (const key of track.keys) {
    if (key.frame === frame) return key;
    if (key.frame < frame && (!left || key.frame > left.frame)) left = key;
    if (key.frame < first.frame) first = key;
    if (key.frame > last.frame) last = key;
  }
  const sampled = sampleIKTarget(track, clip, frame);
  const key: IKTargetKeyframe = {
    id: uid("ik-key"),
    frame,
    target: { ...sampled.target },
    pole: sampled.pole && { ...sampled.pole },
    blend: sampled.blend,
    locked: sampled.locked,
    interp: (left ?? (clip.loop ? last : first)).interp,
  };
  track.keys.push(key);
  track.keys.sort((a, b) => a.frame - b.frame);
  return key;
}

/** Apply one solved IK pose to the upper/lower local keyframes at a clip frame. */
export function applyTwoBoneIKPose(
  doc: ProjectDoc,
  clipId: string,
  frame: number,
  lowerBoneId: string,
  target: { x: number; y: number },
  keyIds?: { upper: string; lower: string },
): ProjectDoc | null {
  const clip = doc.clips.find((candidate) => candidate.id === clipId);
  if (!clip || !Number.isInteger(frame) || frame < 0 || frame >= clip.duration) return null;
  if (clip.ikTracks?.some((track) => track.lowerBoneId === lowerBoneId)) return null;
  const chain = resolveTwoBoneIKChain(doc, clip, frame, lowerBoneId);
  if (!chain) return null;
  const solution = solveTwoBoneIK({ ...chain, target });
  if (!solution) return null;

  const upper = doc.bones.find((bone) => bone.id === chain.upperBoneId);
  const lower = doc.bones.find((bone) => bone.id === chain.lowerBoneId);
  if (!upper || !lower) return null;
  const upperLocal = boneLocalAt(doc, clip, upper, frame);
  const lowerLocal = boneLocalAt(doc, clip, lower, frame);
  const next = cloneDoc(doc);
  const nextClip = next.clips.find((candidate) => candidate.id === clipId);
  if (!nextClip) return null;

  const setRotation = (
    boneId: string,
    local: { x: number; y: number; rotation: number },
    rotation: number,
    newKeyId: string,
  ) => {
    let track = nextClip.tracks.find((candidate) => candidate.boneId === boneId);
    if (!track) {
      track = { boneId, keys: [] };
      nextClip.tracks.push(track);
    }
    let key: Keyframe | undefined = track.keys.find((candidate) => candidate.frame === frame);
    if (!key) {
      key = {
        id: newKeyId,
        frame,
        x: local.x,
        y: local.y,
        rotation: local.rotation,
        interp: "smooth",
        rotationMode: "shortest",
      };
      track.keys.push(key);
      track.keys.sort((a, b) => a.frame - b.frame);
    }
    key.x = local.x;
    key.y = local.y;
    key.rotation = rotation;
  };
  setRotation(chain.upperBoneId, upperLocal, solution.upperRotation, keyIds?.upper ?? uid("key"));
  setRotation(chain.lowerBoneId, lowerLocal, solution.lowerRotation, keyIds?.lower ?? uid("key"));
  return next;
}
