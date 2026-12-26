import { describe, expect, it } from "vitest";
import { blankDoc, type Clip } from "./model";
import { copyTimelineKeys, pasteTimelineKeys, retimeSelectedKeyframes, retimeSelectedSlotKeyframes, timelineKeySelectionId } from "./timelineEditing";

function clipboardFixture() {
  const clip: Clip = {
    id: "clip",
    name: "Timeline paste",
    duration: 16,
    loop: false,
    tracks: [{ boneId: "track", keys: [
      { id: "bone-a", frame: 2, x: 1, y: 2, rotation: 30, interp: "easeInOut" },
      { id: "bone-b", frame: 4, x: 5, y: 6, rotation: 60, interp: "linear" },
    ] }],
    slotTracks: [{ slotId: "track", keys: [
      { id: "slot-a", frame: 5, x: 12, y: -4, rotation: 45, scaleX: -1.25, scaleY: 0.6, opacity: 0.32, interp: "smooth" },
    ] }],
    markers: [],
  };
  const clipboard = copyTimelineKeys(
    clip,
    [{ boneId: "track", keyId: "bone-b" }, { boneId: "track", keyId: "bone-a" }],
    [{ slotId: "track", keyId: "slot-a" }],
  )!;
  return { clip, clipboard };
}

describe("timeline clipboard", () => {
  it("anchors mixed keys at the earliest frame and preserves sorted offsets, interpolation and slot transforms", () => {
    const { clip } = clipboardFixture();
    clip.tracks[0]!.keys[0]!.rotationMode = "shortest";
    clip.tracks[0]!.keys[1]!.rotationMode = "continuous";
    clip.slotTracks![0]!.keys[0]!.rotationMode = "continuous";
    const clipboard = copyTimelineKeys(
      clip,
      [{ boneId: "track", keyId: "bone-b" }, { boneId: "track", keyId: "bone-a" }],
      [{ slotId: "track", keyId: "slot-a" }],
    )!;
    expect(clipboard.keys.map(({ key }) => key.rotationMode)).toEqual(["continuous", "shortest", "continuous"]);
    const slotTransform = { ...clip.slotTracks![0]!.keys[0]! };
    // Copy is a snapshot: changing the source after copying must not affect the paste.
    clip.slotTracks![0]!.keys[0]!.opacity = 1;

    let id = 0;
    const result = pasteTimelineKeys(clip, clipboard, 8, () => `pasted-${++id}`);

    if (!result.ok) throw new Error(`Unexpected paste failure: ${result.reason}`);
    expect(result.tracks?.[0]?.keys).toEqual([
      ...clip.tracks[0]!.keys,
      { id: expect.stringMatching(/^pasted-/), frame: 8, x: 1, y: 2, rotation: 30, interp: "easeInOut", rotationMode: "shortest" },
      { id: expect.stringMatching(/^pasted-/), frame: 10, x: 5, y: 6, rotation: 60, interp: "linear", rotationMode: "continuous" },
    ]);
    expect(result.slotTracks?.[0]?.keys).toEqual([
      { ...slotTransform, opacity: 1 },
      { ...slotTransform, id: expect.stringMatching(/^pasted-/), frame: 11 },
    ]);
    expect(result.slotTracks?.[0]?.keys[1]?.rotationMode).toBe("continuous");
    const insertedIds = [
      ...result.tracks![0]!.keys.slice(2).map((key) => key.id),
      result.slotTracks![0]!.keys[1]!.id,
    ];
    expect(new Set(insertedIds).size).toBe(3);
    expect(result.boneKeys).toHaveLength(2);
    for (const keyId of insertedIds.slice(0, 2)) {
      expect(result.boneKeys).toContainEqual({ boneId: "track", keyId });
    }
    expect(result.slotKeys).toEqual([{ slotId: "track", keyId: insertedIds[2] }]);
    expect(clip.tracks[0]!.keys.map((key) => key.frame)).toEqual([2, 4]);
  });

  it("keeps absent rotation modes absent when copying and pasting legacy keys", () => {
    const { clip } = clipboardFixture();
    const clipboard = copyTimelineKeys(
      clip,
      [{ boneId: "track", keyId: "bone-a" }, { boneId: "track", keyId: "bone-b" }],
      [{ slotId: "track", keyId: "slot-a" }],
    )!;
    let id = 0;
    const pasted = pasteTimelineKeys(clip, clipboard, 8, () => `legacy-paste-${++id}`);
    if (!pasted.ok) throw new Error(`Unexpected paste failure: ${pasted.reason}`);
    expect(pasted.tracks?.[0]?.keys.slice(2).map((key) => key.rotationMode)).toEqual([undefined, undefined]);
    expect(pasted.slotTracks?.[0]?.keys[1]?.rotationMode).toBeUndefined();
  });

  it("rejects the whole paste when a later slot key collides on its track", () => {
    const { clip, clipboard } = clipboardFixture();
    clip.slotTracks![0]!.keys.push({ ...clip.slotTracks![0]!.keys[0]!, id: "occupied", frame: 11 });
    expect(pasteTimelineKeys(clip, clipboard, 8)).toEqual({ ok: false, reason: "collision" });
    expect(clip.tracks[0]!.keys.map((key) => key.frame)).toEqual([2, 4]);
    expect(clip.slotTracks![0]!.keys.map((key) => [key.id, key.frame])).toEqual([["slot-a", 5], ["occupied", 11]]);
  });

  it("allows occupied frames on other tracks and accepts the final playable frame", () => {
    const { clip, clipboard } = clipboardFixture();
    clip.slotTracks![0]!.keys.push({ ...clip.slotTracks![0]!.keys[0]!, id: "other-track", frame: 12 });
    let id = 0;
    const result = pasteTimelineKeys(clip, clipboard, 12, () => `pasted-${++id}`);
    if (!result.ok) throw new Error(`Unexpected paste failure: ${result.reason}`);
    expect(result.tracks?.[0]?.keys.map((key) => key.frame)).toEqual([2, 4, 12, 14]);
    expect(result.slotTracks?.[0]?.keys.map((key) => key.frame)).toEqual([5, 12, 15]);
  });

  it("rejects the entire paste past either clip bound or when a destination track is unavailable", () => {
    const { clip, clipboard } = clipboardFixture();
    expect(pasteTimelineKeys(clip, clipboard, -1)).toEqual({ ok: false, reason: "bounds" });
    expect(pasteTimelineKeys(clip, clipboard, 13)).toEqual({ ok: false, reason: "bounds" });
    expect(clip.slotTracks![0]!.keys.map((key) => key.frame)).toEqual([5]);
    const withoutSlotTracks = { ...clip };
    delete withoutSlotTracks.slotTracks;
    expect(pasteTimelineKeys(withoutSlotTracks, clipboard, 8)).toEqual({ ok: false, reason: "stale" });
    expect(clip.tracks[0]!.keys.map((key) => key.frame)).toEqual([2, 4]);
  });
});

describe("timeline key editing", () => {
  it("retimes selected keys across tracks by the same frame delta and keeps each track sorted", () => {
    const doc = blankDoc(100, 100, 24, "Timeline edit");
    const first = doc.bones[0]!;
    const second = { ...first, id: "bone-second", name: "Second" };
    doc.bones.push(second);
    const clip = doc.clips[0]!;
    clip.duration = 20;
    clip.tracks = [
      { boneId: first!.id, keys: [
        { id: "a", frame: 2, x: 1, y: 0, rotation: 0, interp: "linear" },
        { id: "b", frame: 8, x: 2, y: 0, rotation: 0, interp: "step", rotationMode: "continuous" },
      ] },
      { boneId: second!.id, keys: [
        { id: "c", frame: 4, x: 3, y: 0, rotation: 0, interp: "easeInOut", rotationMode: "shortest" },
        { id: "d", frame: 12, x: 4, y: 0, rotation: 0, interp: "smooth" },
      ] },
    ];

    const delta = retimeSelectedKeyframes(
      clip.tracks,
      [{ boneId: first!.id, keyId: "b" }, { boneId: second!.id, keyId: "c" }],
      3,
      clip.duration,
    );

    expect(delta).toBe(3);
    expect(clip.tracks.map((track) => track.keys.map((key) => [key.id, key.frame]))).toEqual([
      [["a", 2], ["b", 11]],
      [["c", 7], ["d", 12]],
    ]);
    expect(clip.tracks[0]!.keys[1]!.interp).toBe("step");
    expect(clip.tracks[0]!.keys[1]!.rotationMode).toBe("continuous");
    expect(clip.tracks[1]!.keys[0]!.x).toBe(3);
    expect(clip.tracks[1]!.keys[0]!.rotationMode).toBe("shortest");
  });

  it("clamps movement to clip bounds and avoids stationary-key collisions", () => {
    const doc = blankDoc(100, 100, 24, "Timeline boundaries");
    const bone = doc.bones[0]!;
    const track = { boneId: bone.id, keys: [
      { id: "a", frame: 1, x: 0, y: 0, rotation: 0, interp: "linear" as const },
      { id: "b", frame: 5, x: 0, y: 0, rotation: 0, interp: "linear" as const },
      { id: "c", frame: 6, x: 0, y: 0, rotation: 0, interp: "linear" as const },
    ] };

    expect(retimeSelectedKeyframes([track], [{ boneId: bone.id, keyId: "a" }], 4, 10)).toBe(3);
    expect(track.keys.map((key) => [key.id, key.frame])).toEqual([["a", 4], ["b", 5], ["c", 6]]);
    expect(retimeSelectedKeyframes([track], [{ boneId: bone.id, keyId: "a" }], -10, 10)).toBe(-4);
    expect(track.keys.map((key) => [key.id, key.frame])).toEqual([["a", 0], ["b", 5], ["c", 6]]);
  });

  it("leaves tracks unchanged when no selected key can move", () => {
    const doc = blankDoc(100, 100, 24, "Timeline empty");
    const bone = doc.bones[0]!;
    const track = { boneId: bone.id, keys: [
      { id: "a", frame: 0, x: 0, y: 0, rotation: 0, interp: "linear" as const },
      { id: "b", frame: 1, x: 0, y: 0, rotation: 0, interp: "linear" as const },
    ] };

    expect(retimeSelectedKeyframes([track], [{ boneId: bone.id, keyId: "missing" }], 3, 10)).toBe(0);
    expect(retimeSelectedKeyframes([track], [{ boneId: bone.id, keyId: "a" }], 1, 10)).toBe(0);
    expect(track.keys.map((key) => key.frame)).toEqual([0, 1]);
  });

  it("retimes slot transform keys within clip bounds and avoids stationary key collisions", () => {
    const slotId = "animated-slot";
    const track = {
      slotId,
      keys: [
        { id: "a", frame: 1, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, interp: "linear" as const, rotationMode: "continuous" as const },
        { id: "b", frame: 5, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, interp: "step" as const, rotationMode: "shortest" as const },
        { id: "c", frame: 6, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, interp: "smooth" as const },
      ],
    };
    expect(retimeSelectedSlotKeyframes([track], [{ slotId, keyId: "a" }], 4, 10)).toBe(3);
    expect(track.keys.map((key) => [key.id, key.frame])).toEqual([["a", 4], ["b", 5], ["c", 6]]);
    expect(retimeSelectedSlotKeyframes([track], [{ slotId, keyId: "a" }], -10, 10)).toBe(-4);
    expect(track.keys.map((key) => key.frame)).toEqual([0, 5, 6]);
    expect(track.keys[1]!.interp).toBe("step");
    expect(track.keys[0]!.rotationMode).toBe("continuous");
    expect(track.keys[1]!.rotationMode).toBe("shortest");
  });

  it("creates unambiguous multi-track selection identities", () => {
    expect(timelineKeySelectionId({ boneId: "arm", keyId: "left" })).not.toBe(
      timelineKeySelectionId({ boneId: "arm-left", keyId: "" }),
    );
  });
});
