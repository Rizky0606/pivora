import {
  activeClip,
  type Asset,
  type Bone,
  type BoneTrack,
  type Clip,
  type IKConstraintTrack,
  type IKPoint,
  type IKTargetKeyframe,
  type Interp,
  type Keyframe,
  type MeshPoint,
  type MeshVertex,
  type ProjectDoc,
  type SeqFrame,
  type Slot,
  type SlotTransform,
  type SlotTransformKeyframe,
} from "./model";
import { solveTwoBoneIK } from "./twoBoneSolver";

export interface LocalPose {
  x: number;
  y: number;
  rotation: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function monotoneTangent(
  segmentSlope: number,
  adjacentSlope: number,
  span: number,
  distance: number,
): number {
  if (distance <= 0 || segmentSlope * adjacentSlope <= 0) return 0;
  const firstWeight = 2 * span + distance;
  const secondWeight = span + 2 * distance;
  return (firstWeight + secondWeight)
    / (firstWeight / adjacentSlope + secondWeight / segmentSlope);
}

function interpolateValue(
  a: number,
  b: number,
  t: number,
  interp: Interp,
  span: number,
  previous?: number,
  previousDistance = 0,
  next?: number,
  nextDistance = 0,
): number {
  if (interp === "step") return a;
  if (interp === "linear") return lerp(a, b, t);
  if (interp === "easeInOut") return lerp(a, b, t * t * (3 - 2 * t));
  if (span <= 0) return a;

  const slope = (b - a) / span;
  const startTangent = previous === undefined
    ? 0
    : monotoneTangent(
        slope,
        (a - previous) / previousDistance,
        span,
        previousDistance,
      );
  const endTangent = next === undefined
    ? 0
    : monotoneTangent(
        slope,
        (next - b) / nextDistance,
        span,
        nextDistance,
      );
  const t2 = t * t;
  const t3 = t2 * t;
  const value = (2 * t3 - 3 * t2 + 1) * a
    + (t3 - 2 * t2 + t) * span * startTangent
    + (-2 * t3 + 3 * t2) * b
    + (t3 - t2) * span * endTangent;
  return Math.min(Math.max(value, Math.min(a, b)), Math.max(a, b));
}

function angularDelta(from: number, to: number, mode?: "shortest" | "continuous"): number {
  const delta = to - from;
  if (mode === "continuous" || (mode === undefined && Math.abs(delta) >= 360)) return delta;
  const wrapped = ((delta + 180) % 360 + 360) % 360 - 180;
  return Math.abs(wrapped) === 180 ? Math.sign(delta) * 180 : wrapped;
}

function interpolatePose(
  a: Keyframe,
  b: Keyframe,
  t: number,
  span: number,
  previous?: Keyframe,
  previousDistance = 0,
  next?: Keyframe,
  nextDistance = 0,
): LocalPose {
  const rotationEnd = a.rotation + angularDelta(a.rotation, b.rotation, a.rotationMode);
  const rotationPrevious = previous
    ? a.rotation - angularDelta(previous.rotation, a.rotation, previous.rotationMode)
    : undefined;
  const rotationNext = next
    ? rotationEnd + angularDelta(b.rotation, next.rotation, b.rotationMode)
    : undefined;
  return {
    x: interpolateValue(a.x, b.x, t, a.interp, span, previous?.x, previousDistance, next?.x, nextDistance),
    y: interpolateValue(a.y, b.y, t, a.interp, span, previous?.y, previousDistance, next?.y, nextDistance),
    rotation: interpolateValue(
      a.rotation,
      rotationEnd,
      t,
      a.interp,
      span,
      rotationPrevious,
      previousDistance,
      rotationNext,
      nextDistance,
    ),
  };
}

/** Local pose of a bone at a frame: keyframed value, else rest pose. */
export function boneLocalAt(
  _doc: ProjectDoc,
  clip: Clip,
  bone: Bone,
  frame: number,
): LocalPose {
  return boneLocalAtTrack(clip, bone, frame, clip.tracks.find((track) => track.boneId === bone.id));
}

function boneLocalAtTrack(clip: Clip, bone: Bone, frame: number, track: BoneTrack | undefined): LocalPose {
  let keys = track?.keys ?? [];
  for (let i = 1; i < keys.length; i += 1) {
    if ((keys[i - 1] as Keyframe).frame > (keys[i] as Keyframe).frame) {
      keys = [...keys].sort((a, b) => a.frame - b.frame);
      break;
    }
  }
  if (keys.length === 0) {
    return { x: bone.restX, y: bone.restY, rotation: bone.restRotation };
  }
  const first = keys[0] as Keyframe;
  const last = keys[keys.length - 1] as Keyframe;
  if (keys.length === 1 || frame === first.frame) {
    return { x: first.x, y: first.y, rotation: first.rotation };
  }
  if (frame < first.frame || frame > last.frame) {
    if (!clip.loop) {
      const key = frame < first.frame ? first : last;
      return { x: key.x, y: key.y, rotation: key.rotation };
    }
    const span = clip.duration - last.frame + first.frame;
    const wrappedFrame = frame < first.frame ? frame + clip.duration : frame;
    const previous = keys.length > 2 ? keys[keys.length - 2] : first;
    const next = keys.length > 2 ? keys[1] : last;
    const previousDistance = keys.length > 2
      ? last.frame - (previous as Keyframe).frame
      : clip.duration + last.frame - first.frame;
    const nextDistance = keys.length > 2
      ? (next as Keyframe).frame - first.frame
      : clip.duration + last.frame - first.frame;
    return interpolatePose(
      last,
      first,
      span > 0 ? Math.min(1, Math.max(0, (wrappedFrame - last.frame) / span)) : 0,
      span,
      previous,
      previousDistance,
      next,
      nextDistance,
    );
  }
  for (let i = 0; i < keys.length - 1; i += 1) {
    const a = keys[i] as Keyframe;
    const b = keys[i + 1] as Keyframe;
    if (frame >= a.frame && frame < b.frame) {
      const span = b.frame - a.frame;
      const previous = i > 0
        ? keys[i - 1]
        : clip.loop ? last : undefined;
      const next = i + 2 < keys.length
        ? keys[i + 2]
        : clip.loop ? first : undefined;
      const loopSpan = clip.duration - last.frame + first.frame;
      return interpolatePose(
        a,
        b,
        (frame - a.frame) / span,
        span,
        previous,
        i > 0 ? a.frame - (previous as Keyframe).frame : loopSpan,
        next,
        i + 2 < keys.length ? (next as Keyframe).frame - b.frame : loopSpan,
      );
    }
  }
  return { x: last.x, y: last.y, rotation: last.rotation };
}

interface IKTargetSample {
  target: IKPoint;
  pole: IKPoint | null;
  blend: number;
  locked: boolean;
}

/** Sample a nonempty track in unmirrored document coordinates. */
export function sampleIKTarget(track: IKConstraintTrack, clip: Clip, frame: number): IKTargetSample {
  let keys = track.keys;
  for (let i = 1; i < keys.length; i += 1) {
    if (keys[i - 1]!.frame > keys[i]!.frame) {
      keys = [...keys].sort((a, b) => a.frame - b.frame);
      break;
    }
  }
  const first = keys[0]!;
  const last = keys[keys.length - 1]!;
  const hold = (key: IKTargetKeyframe): IKTargetSample => ({
    target: key.target,
    pole: key.pole,
    blend: key.locked ? 1 : key.blend,
    locked: key.locked,
  });
  if (first === last) return hold(first);
  if (clip.loop && (frame < 0 || frame >= clip.duration)) {
    frame %= clip.duration;
    if (frame < 0) frame += clip.duration;
  }
  if (!clip.loop) {
    if (frame <= first.frame) return hold(first);
    if (frame >= last.frame) return hold(last);
  }

  const right = keys.findIndex((key) => key.frame > frame);
  const wraps = right <= 0;
  const aIndex = wraps ? keys.length - 1 : right - 1;
  const bIndex = wraps ? 0 : right;
  const a = keys[aIndex]!;
  const b = keys[bIndex]!;
  if (frame === a.frame || a.locked || a.interp === "step") return hold(a);

  const gap = clip.duration - last.frame + first.frame;
  const span = wraps ? gap : b.frame - a.frame;
  const sample = frame < first.frame ? frame + clip.duration : frame;
  const t = (sample - a.frame) / span;
  const previous = keys[aIndex - 1] ?? (clip.loop ? last : undefined);
  const next = keys[bIndex + 1] ?? (clip.loop ? first : undefined);
  const previousDistance = previous ? aIndex === 0 ? gap : a.frame - previous.frame : 0;
  const nextDistance = next ? bIndex === keys.length - 1 ? gap : next.frame - b.frame : 0;
  const interpolate = (from: number, to: number, prior?: number, following?: number): number =>
    interpolateValue(from, to, t, a.interp, span, prior, previousDistance, following, nextDistance);
  const point = (from: IKPoint, to: IKPoint, prior?: IKPoint | null, following?: IKPoint | null): IKPoint => ({
    x: interpolate(from.x, to.x, prior?.x, following?.x),
    y: interpolate(from.y, to.y, prior?.y, following?.y),
  });
  return {
    target: point(a.target, b.target, previous?.target, next?.target),
    pole: a.pole && b.pole ? point(a.pole, b.pole, previous?.pole, next?.pole) : a.pole,
    blend: interpolate(a.blend, b.blend, previous?.blend, next?.blend),
    locked: false,
  };
}

/** Local transform of a slot at a clip frame, falling back to its static transform. */
export function slotTransformAt(clip: Clip, slot: Slot, frame: number): SlotTransform {
  const track = clip.slotTracks?.find((item) => item.slotId === slot.id);
  let keys = track?.keys ?? [];
  for (let i = 1; i < keys.length; i += 1) {
    if ((keys[i - 1] as SlotTransformKeyframe).frame > (keys[i] as SlotTransformKeyframe).frame) {
      keys = [...keys].sort((a, b) => a.frame - b.frame);
      break;
    }
  }
  if (keys.length === 0) {
    return { x: slot.x, y: slot.y, rotation: slot.rotation, scaleX: slot.scaleX, scaleY: slot.scaleY, opacity: slot.opacity };
  }
  const first = keys[0] as SlotTransformKeyframe;
  const last = keys[keys.length - 1] as SlotTransformKeyframe;
  if (keys.length === 1 || frame === first.frame) return { x: first.x, y: first.y, rotation: first.rotation, scaleX: first.scaleX, scaleY: first.scaleY, opacity: first.opacity };
  const wrapped = frame < first.frame || frame > last.frame;
  if (wrapped && !clip.loop) {
    const key = frame < first.frame ? first : last;
    return { x: key.x, y: key.y, rotation: key.rotation, scaleX: key.scaleX, scaleY: key.scaleY, opacity: key.opacity };
  }
  let a: SlotTransformKeyframe;
  let b: SlotTransformKeyframe;
  let t: number;
  let span: number;
  let previous: SlotTransformKeyframe | undefined;
  let next: SlotTransformKeyframe | undefined;
  let previousDistance = 0;
  let nextDistance = 0;
  if (wrapped) {
    a = last;
    b = first;
    span = clip.duration - last.frame + first.frame;
    const sampleFrame = frame < first.frame ? frame + clip.duration : frame;
    t = span > 0 ? (sampleFrame - last.frame) / span : 0;
    previous = keys.length > 2 ? keys[keys.length - 2] : first;
    next = keys.length > 2 ? keys[1] : last;
    previousDistance = keys.length > 2 ? last.frame - (previous as SlotTransformKeyframe).frame : clip.duration + last.frame - first.frame;
    nextDistance = keys.length > 2 ? (next as SlotTransformKeyframe).frame - first.frame : clip.duration + last.frame - first.frame;
  } else {
    const index = keys.findIndex((key, i) => i < keys.length - 1 && frame >= key.frame && frame < (keys[i + 1] as SlotTransformKeyframe).frame);
    if (index < 0) return { x: last.x, y: last.y, rotation: last.rotation, scaleX: last.scaleX, scaleY: last.scaleY, opacity: last.opacity };
    a = keys[index] as SlotTransformKeyframe;
    b = keys[index + 1] as SlotTransformKeyframe;
    span = b.frame - a.frame;
    t = (frame - a.frame) / span;
    previous = index > 0 ? keys[index - 1] : clip.loop ? last : undefined;
    next = index + 2 < keys.length ? keys[index + 2] : clip.loop ? first : undefined;
    const loopSpan = clip.duration - last.frame + first.frame;
    previousDistance = index > 0 ? a.frame - (previous as SlotTransformKeyframe).frame : loopSpan;
    nextDistance = index + 2 < keys.length ? (next as SlotTransformKeyframe).frame - b.frame : loopSpan;
  }
  const value = (field: keyof SlotTransform): number => {
    const from = a[field];
    const to = field === "rotation" ? from + angularDelta(from, b[field], a.rotationMode) : b[field];
    const prior = previous?.[field];
    const following = next?.[field];
    const adjustedPrevious = field === "rotation" && prior !== undefined
      ? from - angularDelta(prior, from, previous?.rotationMode)
      : prior;
    const adjustedNext = field === "rotation" && following !== undefined
      ? to + angularDelta(b.rotation, following as number, b.rotationMode)
      : following;
    return interpolateValue(from, to, t, a.interp, span, adjustedPrevious, previousDistance, adjustedNext, nextDistance);
  };
  return { x: value("x"), y: value("y"), rotation: value("rotation"), scaleX: value("scaleX"), scaleY: value("scaleY"), opacity: value("opacity") };
}

export interface WorldPose {
  x: number;
  y: number;
  rotation: number;
}

export function rotatePoint(x: number, y: number, deg: number): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

/** Animated FK before applying any constraint, for operations that rewrite FK keys. */
export function boneFKWorldPoses(doc: ProjectDoc, clip: Clip, frame: number): Map<string, WorldPose> {
  return resolveBoneWorldPoses(doc, clip, frame);
}

/** Animated world poses, with constraints resolved before their descendants. */
export function boneWorldPoses(doc: ProjectDoc, clip: Clip, frame: number): Map<string, WorldPose> {
  const constraints = clip.ikTracks?.length
    ? new Map(clip.ikTracks.map((track) => [track.upperBoneId, track]))
    : undefined;
  return resolveBoneWorldPoses(doc, clip, frame, constraints);
}

function blendIKRotation(fk: number, solved: number, blend: number): number {
  if (blend === 1) return solved;
  const delta = (solved - fk) % 360;
  const shortest = delta > 180 ? delta - 360 : delta < -180 ? delta + 360 : delta;
  return fk + shortest * blend;
}

function resolveBoneWorldPoses(
  doc: ProjectDoc,
  clip: Clip,
  frame: number,
  constraints?: Map<string, IKConstraintTrack>,
): Map<string, WorldPose> {
  const byId = new Map(doc.bones.map((b) => [b.id, b]));
  const trackByBoneId = new Map<string, BoneTrack>();
  for (const track of clip.tracks) {
    if (!trackByBoneId.has(track.boneId)) trackByBoneId.set(track.boneId, track);
  }
  const result = new Map<string, WorldPose>();
  const visiting = new Set<string>();
  let cycles = 0;

  const resolve = (bone: Bone): WorldPose => {
    const cached = result.get(bone.id);
    if (cached) return cached;
    if (visiting.has(bone.id)) {
      // Hierarchy cycle guard: treat as root rather than recursing forever.
      cycles += 1;
      const local = boneLocalAtTrack(clip, bone, frame, trackByBoneId.get(bone.id));
      const pose = { x: local.x, y: local.y, rotation: local.rotation };
      result.set(bone.id, pose);
      return pose;
    }
    visiting.add(bone.id);
    const cyclesBeforeParent = cycles;
    const parent = bone.parentId ? byId.get(bone.parentId) : undefined;
    const parentPose = parent ? resolve(parent) : undefined;
    visiting.delete(bone.id);

    // Resolving the parent may have solved this bone as the lower joint of its chain.
    if (constraints && cycles === cyclesBeforeParent) {
      const solved = result.get(bone.id);
      if (solved) return solved;
    }
    const local = boneLocalAtTrack(clip, bone, frame, trackByBoneId.get(bone.id));
    const parentRotation = parentPose?.rotation ?? 0;
    const offset = parentPose ? rotatePoint(local.x, local.y, parentRotation) : local;
    const pose = {
      x: (parentPose?.x ?? 0) + offset.x,
      y: (parentPose?.y ?? 0) + offset.y,
      rotation: parentRotation + local.rotation,
    };
    result.set(bone.id, pose);

    const track = constraints?.get(bone.id);
    if (track && cycles === cyclesBeforeParent) {
      const lower = byId.get(track.lowerBoneId);
      if (lower?.parentId === bone.id) {
        const { target, pole, blend } = sampleIKTarget(track, clip, frame);
        if (blend > 0) {
          const childOffset = boneLocalAtTrack(clip, lower, frame, trackByBoneId.get(lower.id));
          const elbowOffset = rotatePoint(childOffset.x, childOffset.y, pose.rotation);
          const solution = solveTwoBoneIK({
            root: pose,
            parentRotation,
            childOffset,
            childLength: lower.length,
            currentElbow: { x: pose.x + elbowOffset.x, y: pose.y + elbowOffset.y },
            target,
            pole,
            upperLimit: track.upperLimit && { ...track.upperLimit, restRotation: bone.restRotation },
            lowerLimit: track.lowerLimit && { ...track.lowerLimit, restRotation: lower.restRotation },
          });
          if (solution) {
            pose.rotation = parentRotation + blendIKRotation(local.rotation, solution.upperRotation, blend);
            const lowerRotation = blendIKRotation(childOffset.rotation, solution.lowerRotation, blend);
            if (blend === 1) {
              result.set(lower.id, { ...solution.elbow, rotation: pose.rotation + lowerRotation });
            } else {
              const elbow = rotatePoint(childOffset.x, childOffset.y, pose.rotation);
              result.set(lower.id, { x: pose.x + elbow.x, y: pose.y + elbow.y, rotation: pose.rotation + lowerRotation });
            }
          }
        }
      }
    }
    return pose;
  };

  for (const bone of doc.bones) resolve(bone);
  return result;
}

export interface SequenceHit {
  index: number;
  assetId: string;
  startFrame: number;
  duration: number;
}

/** Which exposure of a frame sequence is showing at a timeline frame. */
export function sequenceAt(
  frames: SeqFrame[],
  frame: number,
  loop: boolean,
): SequenceHit | null {
  if (frames.length === 0) return null;
  const total = frames.reduce((sum, f) => sum + Math.max(1, f.duration), 0);
  let t = frame;
  if (loop) {
    t = ((frame % total) + total) % total;
  } else {
    t = Math.min(frame, total - 1);
  }
  let cursor = 0;
  for (let i = 0; i < frames.length; i += 1) {
    const f = frames[i] as SeqFrame;
    const dur = Math.max(1, f.duration);
    if (t >= cursor && t < cursor + dur) {
      return { index: i, assetId: f.assetId, startFrame: cursor, duration: dur };
    }
    cursor += dur;
  }
  const last = frames[frames.length - 1] as SeqFrame;
  return {
    index: frames.length - 1,
    assetId: last.assetId,
    startFrame: total - Math.max(1, last.duration),
    duration: Math.max(1, last.duration),
  };
}

export interface DrawItem {
  slot: Slot;
  asset: Asset;
  x: number;
  y: number;
  rotation: number;
  sequenceIndex: number | null;
  /** Exposures in effect for this clip, including local registration; x/y remain the world slot pivot. */
  sequenceFrames: SeqFrame[] | null;
  /** Deformed world-space vertices before the stage mirror. */
  mesh?: readonly MeshPoint[];
}

/** Exposures in effect for a slot in a clip, or null for image attachments. */
export function effectiveSequenceFrames(clip: Clip, slot: Slot): SeqFrame[] | null {
  if (slot.attachment.kind !== "sequence") return null;
  return clip.sequenceOverrides?.[slot.id] ?? slot.attachment.frames;
}

/** Image asset in effect for a sprite or mesh after timed attachment swaps. */
export function effectiveSpriteAssetId(
  clip: Clip,
  slot: Slot,
  frame: number,
): string | null {
  if (slot.attachment.kind === "sequence") return null;
  const swaps = clip.attachmentSwaps?.[slot.id];
  if (!swaps || swaps.length === 0) return slot.attachment.assetId;
  let current = slot.attachment.assetId;
  let latest = -Infinity;
  for (const swap of swaps) {
    if (swap.frame >= latest && swap.frame <= frame) {
      current = swap.assetId;
      latest = swap.frame;
    }
  }
  return current;
}

/** Resolve a slot's world transform (pivot point position + rotation). */
export function slotWorld(
  slot: Slot,
  bonePoses: Map<string, WorldPose>,
): WorldPose {
  if (!slot.boneId) return { x: slot.x, y: slot.y, rotation: slot.rotation };
  const bone = bonePoses.get(slot.boneId);
  if (!bone) return { x: slot.x, y: slot.y, rotation: slot.rotation };
  const offset = rotatePoint(slot.x, slot.y, bone.rotation);
  return {
    x: bone.x + offset.x,
    y: bone.y + offset.y,
    rotation: bone.rotation + slot.rotation,
  };
}

export function meshOffsetsAt(clip: Clip, slotId: string, frame: number): readonly MeshPoint[] | undefined {
  let keys = clip.meshTracks?.find((track) => track.slotId === slotId)?.keys;
  if (!keys?.length) return undefined;
  if (keys.some((key, i) => i > 0 && keys![i - 1]!.frame > key.frame)) {
    keys = [...keys].sort((a, b) => a.frame - b.frame);
  }
  const first = keys[0]!;
  const last = keys[keys.length - 1]!;
  if (first === last) return first.offsets;
  if (clip.loop && clip.duration > 0 && (frame < 0 || frame >= clip.duration)) {
    frame = ((frame % clip.duration) + clip.duration) % clip.duration;
  }
  if (frame === first.frame) return first.offsets;
  if (frame === last.frame) return last.offsets;
  if (!clip.loop && (frame < first.frame || frame > last.frame)) {
    return frame < first.frame ? first.offsets : last.offsets;
  }

  const target = keys.findIndex((key) => key.frame > frame);
  const wraps = target <= 0;
  const aIndex = wraps ? keys.length - 1 : target - 1;
  const bIndex = wraps ? 0 : target;
  const a = keys[aIndex]!;
  const b = keys[bIndex]!;
  if (frame === a.frame || a.interp === "step") return a.offsets;
  const gap = clip.duration - last.frame + first.frame;
  const span = wraps ? gap : b.frame - a.frame;
  if (span <= 0) return a.offsets;
  const sample = frame < first.frame ? frame + clip.duration : frame;
  const t = (sample - a.frame) / span;
  const previous = keys[aIndex - 1] ?? (clip.loop ? last : undefined);
  const next = keys[bIndex + 1] ?? (clip.loop ? first : undefined);
  const previousDistance = aIndex === 0 ? gap : a.frame - previous!.frame;
  const nextDistance = bIndex === keys.length - 1 ? gap : next!.frame - b.frame;
  return a.offsets.map((from, i) => {
    const to = b.offsets[i]!;
    const prior = previous?.offsets[i];
    const following = next?.offsets[i];
    return {
      x: interpolateValue(from.x, to.x, t, a.interp, span, prior?.x, previousDistance, following?.x, nextDistance),
      y: interpolateValue(from.y, to.y, t, a.interp, span, prior?.y, previousDistance, following?.y, nextDistance),
    };
  });
}

export interface MeshWorldBasis extends MeshPoint {
  xx: number;
  xy: number;
  yx: number;
  yy: number;
}

/** Map normalized source coordinates to world coordinates before the stage mirror. */
export function meshWorldBasis(
  slot: Slot,
  asset: Asset,
  vertex: MeshVertex,
  poses: Map<string, WorldPose>,
  restPoses: Map<string, WorldPose>,
): MeshWorldBasis {
  let x = 0;
  let y = 0;
  let cos = 0;
  let sin = 0;
  let total = 0;
  let bind: WorldPose | undefined;
  for (const { boneId, weight } of vertex.weights) {
    if (weight <= 0) continue;
    const current = poses.get(boneId);
    const rest = restPoses.get(boneId);
    if (!current || !rest) continue;
    // Bind the animated slot placement to its rest parent, then apply current * inverse(rest).
    bind ??= slotWorld(slot, restPoses);
    const delta = current.rotation - rest.rotation;
    const translated = rotatePoint(bind.x - rest.x, bind.y - rest.y, delta);
    const angle = (bind.rotation + delta) * Math.PI / 180;
    x += weight * (current.x + translated.x);
    y += weight * (current.y + translated.y);
    cos += weight * Math.cos(angle);
    sin += weight * Math.sin(angle);
    total += weight;
  }
  const residual = Math.max(0, 1 - total);
  if (residual > 0) {
    const fallback = slotWorld(slot, poses);
    const angle = fallback.rotation * Math.PI / 180;
    x += residual * fallback.x;
    y += residual * fallback.y;
    cos += residual * Math.cos(angle);
    sin += residual * Math.sin(angle);
  }
  // Opposing rotations can cancel exactly, modulo trigonometric roundoff.
  if (Math.hypot(cos, sin) <= Number.EPSILON) {
    cos = 0;
    sin = 0;
  }
  const width = asset.width * slot.scaleX;
  const height = asset.height * slot.scaleY;
  const xx = cos * width;
  const xy = sin * width;
  const yx = -sin * height;
  const yy = cos * height;
  return {
    x: x - xx * slot.pivotX - yx * slot.pivotY,
    y: y - xy * slot.pivotX - yy * slot.pivotY,
    xx, xy, yx, yy,
  };
}

/** The evaluated draw list for a frame, back-to-front. */
export function evaluate(doc: ProjectDoc, frame: number): DrawItem[] {
  const clip = activeClip(doc);
  const bonePoses = boneWorldPoses(doc, clip, frame);
  const assetById = new Map(doc.assets.map((a) => [a.id, a]));
  const items: DrawItem[] = [];
  let restPoses: Map<string, WorldPose> | undefined;
  const slots = [...doc.slots].sort((a, b) => a.z - b.z);
  for (const slot of slots) {
    if (!slot.visible) continue;
    let asset: Asset | undefined;
    let sequenceIndex: number | null = null;
    let sequenceFrames: SeqFrame[] | null = null;
    if (slot.attachment.kind !== "sequence") {
      asset = assetById.get(effectiveSpriteAssetId(clip, slot, frame) ?? slot.attachment.assetId);
    } else {
      sequenceFrames = effectiveSequenceFrames(clip, slot) ?? slot.attachment.frames;
      const hit = sequenceAt(sequenceFrames, frame, slot.attachment.loop);
      if (!hit) continue;
      asset = assetById.get(hit.assetId);
      sequenceIndex = hit.index;
    }
    if (!asset) continue;
    const animatedSlot = { ...slot, ...slotTransformAt(clip, slot, frame) };
    const world = slotWorld(animatedSlot, bonePoses);
    const item: DrawItem = {
      slot: animatedSlot,
      asset,
      x: world.x,
      y: world.y,
      rotation: world.rotation,
      sequenceIndex,
      sequenceFrames,
    };
    if (slot.attachment.kind === "mesh") {
      const offsets = meshOffsetsAt(clip, slot.id, frame);
      const bindPoses = (restPoses ??= restBoneWorldPoses(doc));
      item.mesh = slot.attachment.vertices.map((vertex, i) => {
        const basis = meshWorldBasis(animatedSlot, item.asset, vertex, bonePoses, bindPoses);
        const x = vertex.x + (offsets?.[i]?.x ?? 0);
        const y = vertex.y + (offsets?.[i]?.y ?? 0);
        return { x: basis.x + basis.xx * x + basis.yx * y, y: basis.y + basis.xy * x + basis.yy * y };
      });
    }
    items.push(item);
  }
  return items;
}

/** World pose of every bone in rest pose (no clip keyframes applied). */
export function restBoneWorldPoses(doc: ProjectDoc): Map<string, WorldPose> {
  const restClip: Clip = {
    id: "__rest",
    name: "Rest",
    duration: 1,
    loop: false,
    tracks: [],
    markers: [],
  };
  return boneFKWorldPoses(doc, restClip, 0);
}
