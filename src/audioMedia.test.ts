import { describe, expect, it } from "vitest";
import { MAX_WAV_BYTES, makeLipSyncSwaps, parsePcmWav, pcmSample, readPcmWav, renderOpusPcm } from "./audioMedia";
import { blankDoc } from "./model";
import { createProjectArchive, readProjectArchive } from "./projectArchive";
import { makeZip } from "./zip";

function pcm16(samples: Int16Array, channels = 1, junk = false) {
  const beforeData = junk ? 46 : 36;
  const buffer = new ArrayBuffer(beforeData + 8 + samples.byteLength);
  const out = new DataView(buffer);
  out.setUint32(0, 0x52494646); // RIFF
  out.setUint32(4, buffer.byteLength - 8, true);
  out.setUint32(8, 0x57415645); // WAVE
  out.setUint32(12, 0x666d7420); // fmt
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, channels, true);
  out.setUint32(24, 8_000, true);
  out.setUint32(28, 8_000 * channels * 2, true);
  out.setUint16(32, channels * 2, true);
  out.setUint16(34, 16, true);
  if (junk) {
    out.setUint32(36, 0x4a554e4b); // JUNK with odd size and a padding byte
    out.setUint32(40, 1, true);
    out.setUint8(44, 170);
  }
  out.setUint32(beforeData, 0x64617461); // data
  out.setUint32(beforeData + 4, samples.byteLength, true);
  for (let i = 0; i < samples.length; i += 1) out.setInt16(beforeData + 8 + i * 2, samples[i]!, true);
  return buffer;
}

describe("WAV PCM", () => {
  it("locates a padded chunk and reads signed stereo samples from an archive subview", () => {
    const wavBytes = new Uint8Array(pcm16(new Int16Array([-32768, 16384, 8192, -8192]), 2, true));
    const larger = new Uint8Array(wavBytes.length + 30);
    larger.set(wavBytes, 11);
    const wav = parsePcmWav(larger.subarray(11, 11 + wavBytes.length));
    expect(wav.duration).toBe(2 / 8_000);
    expect(pcmSample(wav, 0, 0)).toBe(-1);
    expect(pcmSample(wav, 0, 1)).toBe(0.5);
    expect(pcmSample(wav, 1, 1)).toBe(-0.25);
  });

  it("rejects non-PCM encoding, incorrect chunk sizes and partial sample frames regardless of MIME", async () => {
    const floatEncoding = pcm16(new Int16Array([0]));
    new DataView(floatEncoding).setUint16(20, 3, true);
    await expect(readPcmWav(new Blob([floatEncoding], { type: "audio/wav" }))).rejects.toThrow(/WAV PCM/);
    const truncated = pcm16(new Int16Array([0]));
    new DataView(truncated).setUint32(40, 6, true);
    expect(() => parsePcmWav(truncated)).toThrow(/WAV PCM/);
    expect(() => parsePcmWav(pcm16(new Int16Array([1, 2, 3]), 2))).toThrow(/WAV PCM/);
    await expect(readPcmWav(new Blob([new ArrayBuffer(MAX_WAV_BYTES + 1)]))).rejects.toThrow(/10 MiB/);
  });

  it("mixes only the selected time interval, applying trim and gain after timeline silence", () => {
    const samples = new Int16Array(1_600).fill(-16384, 800).fill(16384, 0, 800);
    const wav = parsePcmWav(pcm16(samples));
    const track = { assetId: "wav", startFrame: 3, offsetSeconds: 0.1, gain: 0.5, muted: false };
    const before = new Float32Array(3);
    renderOpusPcm(before, wav, track, 10, 2, 4_798);
    expect(Array.from(before)).toEqual([0, 0, -0.25]);
    const end = new Float32Array(3);
    renderOpusPcm(end, wav, track, 10, 3, 4_799);
    expect(Array.from(end)).toEqual([-0.25, 0, 0]);
  });
});

describe("archived WAV assets", () => {
  it("round-trips separate WAV attachment metadata and rejects invalid WAV bytes on import", async () => {
    const doc = blankDoc(320, 240, 24, "Audio");
    const bytes = new Uint8Array(pcm16(new Int16Array(800)));
    const audio = { id: "voice", name: "suara.wav", blobKey: "audio-blob", mime: "audio/wav" as const, duration: 0.1 };
    doc.audioAssets = [audio];
    doc.clips[0]!.audio = { assetId: audio.id, startFrame: 0, offsetSeconds: 0, gain: 1, muted: false };
    const item = { blobKey: audio.blobKey, name: audio.name, mimeType: audio.mime };
    const restored = await readProjectArchive(await createProjectArchive(doc.name, JSON.stringify(doc), [
      { ...item, blob: new Blob([bytes], { type: item.mimeType }) },
    ]));
    expect(JSON.parse(restored.doc).clips[0].audio).toEqual(doc.clips[0]!.audio);
    expect(await restored.assets[0]!.blob.arrayBuffer()).toEqual(bytes.buffer);

    // Restore recomputes ZIP CRC successfully; the failure must come from inspecting the WAV header.
    new DataView(bytes.buffer).setUint16(20, 3, true);
    const path = "assets/000.bin";
    const encoder = new TextEncoder();
    const archive = makeZip([
      { name: "project.json", data: encoder.encode(JSON.stringify(doc)) },
      { name: "manifest.json", data: encoder.encode(JSON.stringify({
        format: "pivora-animproj", version: 1, name: doc.name, assets: [{ ...item, path, size: bytes.length }],
      })) },
      { name: path, data: bytes },
    ]);
    await expect(readProjectArchive(archive)).rejects.toThrow(/audio suara.wav tidak valid.*WAV PCM/i);
  });
});

describe("lip-sync swaps from PCM", () => {
  it("uses RMS rather than signed average, honors offset and placement, and returns to the base image", () => {
    const samples = new Int16Array(5 * 800 * 2);
    // Source frame 0 is trimmed; source frames 1 and 4 are silent.
    for (let i = 0; i < 800; i += 1) {
      samples[i * 2] = 16_384;
      samples[(1_600 + i) * 2] = 16_384;
      samples[(1_600 + i) * 2 + 1] = -16_384;
      samples[(2_400 + i) * 2] = 1_200;
      samples[(2_400 + i) * 2 + 1] = -1_200;
    }
    const wav = parsePcmWav(pcm16(samples, 2));
    const track = { startFrame: 2, offsetSeconds: 0.1 };
    expect(makeLipSyncSwaps(wav, track, 10, 10, "base", "open")).toEqual([
      { frame: 3, assetId: "open" }, { frame: 5, assetId: "base" },
    ]);
    expect(makeLipSyncSwaps(wav, track, 10, 4, "base", "open")).toEqual([{ frame: 3, assetId: "open" }]);
  });

  it("emits no swaps for silence and closes when the source ends before the clip", () => {
    const track = { startFrame: 0, offsetSeconds: 0 };
    expect(makeLipSyncSwaps(parsePcmWav(pcm16(new Int16Array(800))), track, 10, 3, "base", "open")).toEqual([]);
    expect(makeLipSyncSwaps(parsePcmWav(pcm16(new Int16Array(800).fill(16_384))), track, 10, 3, "base", "open")).toEqual([
      { frame: 0, assetId: "open" }, { frame: 1, assetId: "base" },
    ]);
  });
});
