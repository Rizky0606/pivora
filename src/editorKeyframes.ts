import { activeClip, uid, type Bone, type Clip, type Keyframe, type ProjectDoc, type Slot, type SlotTransformKeyframe } from "./model";
import { boneLocalAt, slotTransformAt } from "./animationEvaluator";

export const ensureKey = (draft: ProjectDoc, boneId: string, atFrame: number): Keyframe => {
  const draftClip = activeClip(draft);
  const bone = draft.bones.find((b) => b.id === boneId) as Bone;
  let track = draftClip.tracks.find((t) => t.boneId === boneId);
  if (!track) {
    track = { boneId, keys: [] };
    draftClip.tracks.push(track);
  }
  let existing = track.keys.find((k) => k.frame === atFrame);
  if (!existing) {
    const local = boneLocalAt(draft, draftClip, bone, atFrame);
    existing = {
      id: uid("key"),
      frame: atFrame,
      x: local.x,
      y: local.y,
      rotation: local.rotation,
      interp: "smooth",
      rotationMode: "shortest",
    };
    track.keys.push(existing);
    track.keys.sort((a, b) => a.frame - b.frame);
  }
  return existing;
};

export const keyAtFrame = (clip: Clip, boneId: string, atFrame: number): Keyframe | null => {
  const track = clip.tracks.find((t) => t.boneId === boneId);
  return track?.keys.find((k) => k.frame === atFrame) ?? null;
};

export const ensureSlotTransformKey = (
  draft: ProjectDoc,
  slotId: string,
  atFrame: number,
): SlotTransformKeyframe => {
  const draftClip = activeClip(draft);
  const slot = draft.slots.find((item) => item.id === slotId) as Slot;
  let track = draftClip.slotTracks?.find((item) => item.slotId === slotId);
  if (!track) {
    track = { slotId, keys: [] };
    (draftClip.slotTracks ??= []).push(track);
  }
  let existing = track.keys.find((key) => key.frame === atFrame);
  if (!existing) {
    const transform = slotTransformAt(draftClip, slot, atFrame);
    existing = { id: uid("slot-key"), frame: atFrame, ...transform, interp: "smooth", rotationMode: "shortest" };
    track.keys.push(existing);
    track.keys.sort((a, b) => a.frame - b.frame);
  }
  return existing;
};

export const slotKeyAtFrame = (clip: Clip, slotId: string, atFrame: number): SlotTransformKeyframe | null =>
  clip.slotTracks?.find((track) => track.slotId === slotId)?.keys.find((key) => key.frame === atFrame) ?? null;
