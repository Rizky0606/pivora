import { test, type BenchRunOptions } from "vitest";
import { boneWorldPoses, evaluate } from "./animationEvaluator";
import type { ProjectDoc } from "./model";
import { sampleDoc } from "./sampleProjects";

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Add independent copies of the sample rig and its active animation to one document. */
function makeScaledDoc(source: ProjectDoc, rigCopies: number): ProjectDoc {
  const doc = copy(source);
  const sourceBones = source.bones;
  const sourceSlots = source.slots;
  const sourceClip = source.clips.find((clip) => clip.id === source.activeClipId);
  const activeClip = doc.clips.find((clip) => clip.id === doc.activeClipId);
  if (!sourceClip || !activeClip) throw new Error("Sample active clip is missing");

  for (let copyIndex = 1; copyIndex < rigCopies; copyIndex += 1) {
    const suffix = `-rig${copyIndex}`;
    const boneIds = new Map(sourceBones.map((bone) => [bone.id, `${bone.id}${suffix}`]));
    const slotIds = new Map(sourceSlots.map((slot) => [slot.id, `${slot.id}${suffix}`]));
    const offsetX = source.width * copyIndex;

    for (const bone of sourceBones) {
      const cloned = copy(bone);
      cloned.id = boneIds.get(bone.id) as string;
      cloned.parentId = bone.parentId ? (boneIds.get(bone.parentId) as string) : null;
      if (!bone.parentId) cloned.restX += offsetX;
      doc.bones.push(cloned);
    }

    for (const slot of sourceSlots) {
      const cloned = copy(slot);
      cloned.id = slotIds.get(slot.id) as string;
      cloned.boneId = slot.boneId ? (boneIds.get(slot.boneId) as string) : null;
      if (cloned.attachment.kind === "sequence") {
        for (const frame of cloned.attachment.frames) frame.id += suffix;
      }
      doc.slots.push(cloned);
    }

    activeClip.tracks.push(...sourceClip.tracks.map((track) => {
      const cloned = copy(track);
      cloned.boneId = boneIds.get(track.boneId) as string;
      for (const key of cloned.keys) {
        key.id += suffix;
        if (track.boneId === sourceBones.find((bone) => bone.parentId === null)?.id) key.x += offsetX;
      }
      return cloned;
    }));

    for (const [slotId, frames] of Object.entries(sourceClip.sequenceOverrides ?? {})) {
      const clonedFrames = copy(frames);
      for (const frame of clonedFrames) frame.id += suffix;
      (activeClip.sequenceOverrides ??= {})[slotIds.get(slotId) as string] = clonedFrames;
    }
    for (const [slotId, swaps] of Object.entries(sourceClip.attachmentSwaps ?? {})) {
      (activeClip.attachmentSwaps ??= {})[slotIds.get(slotId) as string] = copy(swaps);
    }
  }

  return doc;
}

const sample = sampleDoc(1024, 1024, 24, "Model benchmark");
const scaled = makeScaledDoc(sample, 8);
const sampleClip = sample.clips.find((clip) => clip.id === sample.activeClipId);
const scaledClip = scaled.clips.find((clip) => clip.id === scaled.activeClipId);
if (!sampleClip || !scaledClip) throw new Error("Benchmark fixture active clip is missing");

function fixtureDescription(doc: ProjectDoc, clipDuration: number): string {
  const clip = doc.clips.find((entry) => entry.id === doc.activeClipId);
  const keys = clip?.tracks.reduce((sum, track) => sum + track.keys.length, 0) ?? 0;
  const sequences = doc.slots.filter((slot) => slot.attachment.kind === "sequence").length;
  const swaps = Object.values(clip?.attachmentSwaps ?? {}).reduce((sum, entries) => sum + entries.length, 0);
  return `${doc.bones.length} bones, ${doc.slots.length} slots, ${keys} active keys, ${sequences} sequences, ${swaps} swaps, ${clipDuration}f`;
}
const runtime = (globalThis as typeof globalThis & {
  process?: { version: string; platform: string; arch: string };
}).process;

const runOptions = {
  time: 1500,
  warmupTime: 500,
  iterations: 128,
  warmupIterations: 32,
} satisfies BenchRunOptions;

const diagnosticRunOptions = {
  time: 750,
  warmupTime: 250,
  iterations: 64,
  warmupIterations: 16,
} satisfies BenchRunOptions;

test("evaluate(doc, frame)", async ({ bench }) => {
  console.info(`Environment: Node ${runtime?.version ?? "unknown"}, ${runtime?.platform ?? "unknown"}/${runtime?.arch ?? "unknown"}`);
  console.info(`Fixtures: sample ${fixtureDescription(sample, sampleClip.duration)}; scaled ${fixtureDescription(scaled, scaledClip.duration)}`);

  let sampleFrame = 0;
  const sampleBenchmark = bench(`sampleDoc · ${fixtureDescription(sample, sampleClip.duration)}`, {
    retainSamples: true,
  }, () => {
    sampleFrame = (sampleFrame + 1) % sampleClip.duration;
    return evaluate(sample, sampleFrame);
  });

  let scaledFrame = 0;
  const scaledBenchmark = bench(`8× sample rigs · ${fixtureDescription(scaled, scaledClip.duration)}`, {
    retainSamples: true,
  }, () => {
    scaledFrame = (scaledFrame + 1) % scaledClip.duration;
    return evaluate(scaled, scaledFrame);
  });

  await Promise.all([sampleBenchmark.run(runOptions), scaledBenchmark.run(runOptions)]);
});

test("evaluator stage diagnostics", async ({ bench }) => {
  console.info(`Environment: Node ${runtime?.version ?? "unknown"}, ${runtime?.platform ?? "unknown"}/${runtime?.arch ?? "unknown"}`);
  console.info(`Fixtures: sample ${fixtureDescription(sample, sampleClip.duration)}; scaled ${fixtureDescription(scaled, scaledClip.duration)}`);

  let sampleFrame = 0;
  let scaledFrame = 0;
  const registrations = [
    bench(`sample boneWorldPoses · ${fixtureDescription(sample, sampleClip.duration)}`, { retainSamples: true }, () => {
      sampleFrame = (sampleFrame + 1) % sampleClip.duration;
      return boneWorldPoses(sample, sampleClip, sampleFrame);
    }),
    bench(`sample evaluate · ${fixtureDescription(sample, sampleClip.duration)}`, { retainSamples: true }, () => {
      sampleFrame = (sampleFrame + 1) % sampleClip.duration;
      return evaluate(sample, sampleFrame);
    }),
    bench(`8× boneWorldPoses · ${fixtureDescription(scaled, scaledClip.duration)}`, { retainSamples: true }, () => {
      scaledFrame = (scaledFrame + 1) % scaledClip.duration;
      return boneWorldPoses(scaled, scaledClip, scaledFrame);
    }),
    bench(`8× evaluate · ${fixtureDescription(scaled, scaledClip.duration)}`, { retainSamples: true }, () => {
      scaledFrame = (scaledFrame + 1) % scaledClip.duration;
      return evaluate(scaled, scaledFrame);
    }),
  ];

  for (const registration of registrations) await registration.run(diagnosticRunOptions);
});
