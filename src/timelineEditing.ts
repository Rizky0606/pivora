import { uid, type BoneTrack, type Clip, type Keyframe, type SlotTrack, type SlotTransformKeyframe } from "./model";

export interface TimelineKeyRef {
  boneId: string;
  keyId: string;
}

export function timelineKeySelectionId({ boneId, keyId }: TimelineKeyRef): string {
  return `${boneId}\u0000${keyId}`;
}

export interface TimelineSlotKeyRef {
  slotId: string;
  keyId: string;
}

type CopiedTimelineKey =
  | { kind: "bone"; trackId: string; key: Keyframe }
  | { kind: "slot"; trackId: string; key: SlotTransformKeyframe };

export interface TimelineKeyClipboard {
  readonly firstFrame: number;
  readonly keys: readonly CopiedTimelineKey[];
}

export function copyTimelineKeys(
  clip: Clip,
  bones: readonly TimelineKeyRef[],
  slots: readonly TimelineSlotKeyRef[],
): TimelineKeyClipboard | null {
  const keys: CopiedTimelineKey[] = [];
  const seen = new Set<object>();
  let firstFrame = Infinity;
  for (const { boneId, keyId } of bones) {
    const key = clip.tracks.find((track) => track.boneId === boneId)?.keys.find((item) => item.id === keyId);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    keys.push({ kind: "bone", trackId: boneId, key: { ...key } });
    firstFrame = Math.min(firstFrame, key.frame);
  }
  for (const { slotId, keyId } of slots) {
    const key = clip.slotTracks?.find((track) => track.slotId === slotId)?.keys.find((item) => item.id === keyId);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    keys.push({ kind: "slot", trackId: slotId, key: { ...key } });
    firstFrame = Math.min(firstFrame, key.frame);
  }
  return keys.length ? { firstFrame, keys } : null;
}

type TimelineKeyPaste =
  | { ok: false; reason: "bounds" | "collision" | "stale" }
  | { ok: true; boneKeys: TimelineKeyRef[]; slotKeys: TimelineSlotKeyRef[]; tracks: BoneTrack[] | undefined; slotTracks: SlotTrack[] | undefined };

/** Rejects the whole paste on any conflict; never overwrites, shifts, or creates tracks. */
export function pasteTimelineKeys(
  clip: Clip,
  clipboard: TimelineKeyClipboard,
  frame: number,
  makeId = () => uid("key"),
): TimelineKeyPaste {
  const pendingBones = new Map<BoneTrack, Map<number, Keyframe>>();
  const pendingSlots = new Map<SlotTrack, Map<number, SlotTransformKeyframe>>();

  function reserve<T extends { keys: K[] }, K extends Keyframe>(
    pending: Map<T, Map<number, K>>, track: T, target: number, key: K,
  ): boolean {
    let additions = pending.get(track);
    if (!additions) {
      additions = new Map();
      pending.set(track, additions);
    }
    if (additions.has(target) || track.keys.some((item) => item.frame === target)) return false;
    additions.set(target, key);
    return true;
  }

  for (const entry of clipboard.keys) {
    const target = frame + (entry.key.frame - clipboard.firstFrame);
    if (!Number.isInteger(target) || target < 0 || target >= clip.duration) return { ok: false, reason: "bounds" };
    if (entry.kind === "bone") {
      const track = clip.tracks.find((item) => item.boneId === entry.trackId);
      if (!track) return { ok: false, reason: "stale" };
      if (!reserve(pendingBones, track, target, entry.key)) return { ok: false, reason: "collision" };
    } else {
      const track = clip.slotTracks?.find((item) => item.slotId === entry.trackId);
      if (!track) return { ok: false, reason: "stale" };
      if (!reserve(pendingSlots, track, target, entry.key)) return { ok: false, reason: "collision" };
    }
  }

  function insert<T extends { keys: K[] }, K extends Keyframe>(
    tracks: T[], pending: Map<T, Map<number, K>>, onInsert: (track: T, keyId: string) => void,
  ): T[] | undefined {
    if (!pending.size) return;
    return tracks.map((track) => {
      const additions = pending.get(track);
      if (!additions) return track;
      const keys = [...track.keys];
      for (const [target, key] of additions) {
        const id = makeId();
        keys.push({ ...key, id, frame: target });
        onInsert(track, id);
      }
      keys.sort((a, b) => a.frame - b.frame);
      return { ...track, keys };
    });
  }

  const boneKeys: TimelineKeyRef[] = [];
  const slotKeys: TimelineSlotKeyRef[] = [];
  const tracks = insert(clip.tracks, pendingBones, (track, keyId) => boneKeys.push({ boneId: track.boneId, keyId }));
  const slotTracks = clip.slotTracks && insert(clip.slotTracks, pendingSlots, (track, keyId) => slotKeys.push({ slotId: track.slotId, keyId }));
  return { ok: true, boneKeys, slotKeys, tracks, slotTracks };
}

export function retimeSelectedSlotKeyframes(
  tracks: SlotTrack[],
  selected: readonly TimelineSlotKeyRef[],
  requestedDelta: number,
  duration: number,
): number {
  if (duration < 1 || selected.length === 0) return 0;
  const selectedByTrack = new Map<string, Set<string>>();
  for (const { slotId, keyId } of selected) {
    let ids = selectedByTrack.get(slotId);
    if (!ids) {
      ids = new Set();
      selectedByTrack.set(slotId, ids);
    }
    ids.add(keyId);
  }

  let found = false;
  let minDelta = Number.NEGATIVE_INFINITY;
  let maxDelta = Number.POSITIVE_INFINITY;
  for (const track of tracks) {
    const ids = selectedByTrack.get(track.slotId);
    if (!ids) continue;
    for (const key of track.keys) {
      if (!ids.has(key.id)) continue;
      found = true;
      minDelta = Math.max(minDelta, -key.frame);
      maxDelta = Math.min(maxDelta, duration - 1 - key.frame);
    }
  }
  if (!found) return 0;
  let delta = Math.max(minDelta, Math.min(maxDelta, Math.round(requestedDelta)));
  const collides = (candidate: number) => tracks.some((track) => {
    const ids = selectedByTrack.get(track.slotId);
    if (!ids) return false;
    const stationary = new Set(track.keys.filter((key) => !ids.has(key.id)).map((key) => key.frame));
    return track.keys.some((key) => ids.has(key.id) && stationary.has(key.frame + candidate));
  });
  while (delta !== 0 && collides(delta)) delta += delta > 0 ? -1 : 1;
  if (delta === 0) return 0;
  for (const track of tracks) {
    const ids = selectedByTrack.get(track.slotId);
    if (!ids) continue;
    for (const key of track.keys) if (ids.has(key.id)) key.frame += delta;
    track.keys.sort((a, b) => a.frame - b.frame);
  }
  return delta;
}

/** Retimes selected keys together, clamped to clip bounds and stationary-key collisions. */
export function retimeSelectedKeyframes(
  tracks: BoneTrack[],
  selected: readonly TimelineKeyRef[],
  requestedDelta: number,
  duration: number,
): number {
  const selectedByTrack = new Map<string, Set<string>>();
  for (const { boneId, keyId } of selected) {
    let ids = selectedByTrack.get(boneId);
    if (!ids) {
      ids = new Set();
      selectedByTrack.set(boneId, ids);
    }
    ids.add(keyId);
  }

  let foundSelectedKey = false;
  let maxDelta = Number.POSITIVE_INFINITY;
  let minDelta = Number.NEGATIVE_INFINITY;
  for (const track of tracks) {
    const ids = selectedByTrack.get(track.boneId);
    if (!ids) continue;
    for (const key of track.keys) {
      if (!ids.has(key.id)) continue;
      foundSelectedKey = true;
      maxDelta = Math.min(maxDelta, duration - 1 - key.frame);
      minDelta = Math.max(minDelta, -key.frame);
    }
  }
  if (!foundSelectedKey || duration < 1) return 0;

  let delta = Math.max(minDelta, Math.min(maxDelta, Math.round(requestedDelta)));

  const collides = (candidate: number): boolean => {
    for (const track of tracks) {
      const ids = selectedByTrack.get(track.boneId);
      if (!ids) continue;
      const stationaryFrames = new Set(
        track.keys.filter((key) => !ids.has(key.id)).map((key) => key.frame),
      );
      for (const key of track.keys) {
        if (ids.has(key.id) && stationaryFrames.has(key.frame + candidate)) return true;
      }
    }
    return false;
  };

  while (delta !== 0 && collides(delta)) delta += delta > 0 ? -1 : 1;
  if (delta === 0) return 0;

  for (const track of tracks) {
    const ids = selectedByTrack.get(track.boneId);
    if (!ids) continue;
    for (const key of track.keys) {
      if (ids.has(key.id)) key.frame += delta;
    }
    track.keys.sort((a, b) => a.frame - b.frame);
  }
  return delta;
}
