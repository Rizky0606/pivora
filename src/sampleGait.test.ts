import { describe, expect, it } from "vitest";
import { boneWorldPoses, rotatePoint } from "./animationEvaluator";
import { buildPresetClip, matchBoneRoles, SIDE_PRESET_CLIPS } from "./animationPresets";
import { parseProjectDoc } from "./projectValidation";
import { refreshSampleGaits, sideSampleDoc } from "./sampleProjects";

const sample = () => sideSampleDoc(1024, 1024, 24, "Contoh");

describe("side sample locomotion", () => {
  it("keeps the walk grounded and gives the run two distinct flight phases", () => {
    const doc = sample();
    for (const [running, clipId] of [[false, "clip-samping-berjalan"], [true, "clip-samping-berlari"]] as const) {
      const clip = doc.clips.find((clip) => clip.id === clipId)!;
      const floor = 550 + 330 * 0.91 + 53;
      const foot = (frame: number, side: string) => {
        const pose = boneWorldPoses(doc, clip, frame).get(`bone-kaki-${side}`)!;
        const heel = rotatePoint(-38, 53, pose.rotation);
        const toe = rotatePoint(104, 53, pose.rotation);
        return { floorY: pose.y + Math.max(heel.y, toe.y), rotation: pose.rotation, x: pose.x };
      };
      const frames = Array.from({ length: clip.duration * 2 }, (_, i) => i / 2);
      const both = frames.map((frame) => Math.max(foot(frame, "dekat").floorY, foot(frame, "jauh").floorY));
      expect(Math.max(...both)).toBeLessThan(floor + 3);
      expect(foot(0, "dekat").rotation).toBeLessThan(-4);
      expect(foot(running ? 6 : 17, "dekat").rotation).toBeGreaterThan(10);
      expect(foot(running ? 5 : 14, "dekat").x).toBeLessThan(foot(1, "dekat").x - 70);
      if (running) {
        for (const frame of [8, 18]) expect(both[frame * 2]).toBeLessThan(floor - 12);
      } else {
        expect(Math.min(...both)).toBeGreaterThan(floor - 3);
      }
      expect(Math.abs(foot(clip.duration - 0.5, "dekat").x - foot(0, "dekat").x)).toBeLessThan(14);
    }
    expect(parseProjectDoc(doc)).toEqual(doc);
  });

  it("upgrades untouched legacy tracks once without replacing edited motion", () => {
    const doc = sideSampleDoc(1280, 720, 24, "Contoh tersimpan");
    const { roles } = matchBoneRoles(doc);
    const [walk, run] = ["clip-samping-berjalan", "clip-samping-berlari"].map((id) => {
      const clip = doc.clips.find((clip) => clip.id === id)!;
      clip.tracks = buildPresetClip(SIDE_PRESET_CLIPS.find((spec) => spec.id === id)!, roles, { scale: 720 / 1024 }).tracks;
      return clip;
    });
    run!.tracks[0]!.keys[0]!.y += 2;
    const edited = structuredClone(run);
    const exposures = structuredClone(walk!.sequenceOverrides);
    expect(refreshSampleGaits(doc)).toBe(true);
    expect(walk!.tracks.find((track) => track.boneId === "bone-kaki-dekat")?.keys).toHaveLength(32);
    expect(walk!.sequenceOverrides).toEqual(exposures);
    expect(run).toEqual(edited);
    expect(refreshSampleGaits(doc)).toBe(false);
  });
});
