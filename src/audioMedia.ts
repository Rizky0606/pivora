import type { AttachmentSwap, ClipAudio } from "./model";

export const WAV_MIME = "audio/wav";
export const MAX_WAV_BYTES = 10 * 1024 * 1024;
export const MAX_AUDIO_GAIN = 1;
export const OPUS_SAMPLE_RATE = 48_000;

export interface PcmWav {
  data: DataView;
  sampleRate: number;
  channels: number;
  bytesPerSample: number;
  frames: number;
  duration: number;
}

/** Parse the actual RIFF chunks, not the filename or browser-provided MIME. */
export function parsePcmWav(buffer: ArrayBuffer | Uint8Array): PcmWav {
  const bad = (): never => { throw new Error("File harus berupa WAV PCM bilangan bulat yang valid (mono/stereo, 8–192 kHz, 8/16/24/32 bit)."); };
  if (buffer.byteLength > MAX_WAV_BYTES) throw new Error("File WAV melebihi batas 10 MiB.");
  const view = buffer instanceof Uint8Array
    ? new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
    : new DataView(buffer);
  if (view.byteLength < 44 || view.getUint32(0) !== 0x52494646 /* RIFF */
    || view.getUint32(8) !== 0x57415645 /* WAVE */ || view.getUint32(4, true) !== view.byteLength - 8) return bad();
  let format: { channels: number; sampleRate: number; bytesPerSample: number; blockAlign: number } | undefined;
  let data: DataView | undefined;
  for (let pos = 12; pos < view.byteLength;) {
    if (view.byteLength - pos < 8) return bad();
    const kind = view.getUint32(pos);
    const size = view.getUint32(pos + 4, true);
    const start = pos + 8;
    pos = start + size + (size & 1);
    if (pos > view.byteLength) return bad();
    if (kind === 0x666d7420 /* fmt */) {
      if (format || size < 16) return bad();
      const encoding = view.getUint16(start, true);
      const bits = view.getUint16(start + 14, true);
      if (encoding === 0xfffe) {
        // WAVE_FORMAT_EXTENSIBLE with the integer PCM subtype GUID.
        if (size < 40 || view.getUint16(start + 16, true) < 22 || view.getUint16(start + 16, true) > size - 18
          || view.getUint16(start + 18, true) === 0 || view.getUint16(start + 18, true) > bits
          || view.getUint32(start + 24) !== 0x01000000 || view.getUint32(start + 28) !== 0x00001000
          || view.getUint32(start + 32) !== 0x800000aa || view.getUint32(start + 36) !== 0x00389b71) return bad();
      } else if (encoding !== 1) return bad();
      const channels = view.getUint16(start + 2, true);
      const sampleRate = view.getUint32(start + 4, true);
      const blockAlign = view.getUint16(start + 12, true);
      const bytesPerSample = bits / 8;
      if ((channels !== 1 && channels !== 2) || sampleRate < 8_000 || sampleRate > 192_000
        || ![8, 16, 24, 32].includes(bits) || blockAlign !== channels * bytesPerSample
        || view.getUint32(start + 8, true) !== sampleRate * blockAlign) return bad();
      format = { channels, sampleRate, bytesPerSample, blockAlign };
    } else if (kind === 0x64617461 /* data */) {
      if (!format || data) return bad();
      data = new DataView(view.buffer, view.byteOffset + start, size);
    }
  }
  if (!format || !data || !data.byteLength || data.byteLength % format.blockAlign) return bad();
  const frames = data.byteLength / format.blockAlign;
  return { data, sampleRate: format.sampleRate, channels: format.channels, bytesPerSample: format.bytesPerSample, frames, duration: frames / format.sampleRate };
}

export async function readPcmWav(blob: Blob): Promise<PcmWav> {
  if (blob.size > MAX_WAV_BYTES) throw new Error("File WAV melebihi batas 10 MiB.");
  return parsePcmWav(await blob.arrayBuffer());
}

export function pcmSample(wav: PcmWav, frame: number, channel: number): number {
  const pos = (frame * wav.channels + channel) * wav.bytesPerSample;
  if (wav.bytesPerSample === 1) return (wav.data.getUint8(pos) - 128) / 128;
  if (wav.bytesPerSample === 2) return wav.data.getInt16(pos, true) / 32768;
  if (wav.bytesPerSample === 3) return ((wav.data.getInt8(pos + 2) << 16) | wav.data.getUint16(pos, true)) / 8388608;
  return wav.data.getInt32(pos, true) / 2147483648;
}

export function audioTimeAtFrame(track: Pick<ClipAudio, "startFrame" | "offsetSeconds">, fps: number, frame: number): number {
  return track.offsetSeconds + (frame - track.startFrame) / fps;
}

/** Measure PCM RMS per animation frame, including every channel; hysteresis avoids chatter. */
export function makeLipSyncSwaps(
  wav: PcmWav,
  track: Pick<ClipAudio, "startFrame" | "offsetSeconds">,
  fps: number,
  clipFrames: number,
  closedAssetId: string,
  openAssetId: string,
): AttachmentSwap[] {
  const swaps: AttachmentSwap[] = [];
  let open = false;
  for (let frame = track.startFrame; frame < clipFrames; frame += 1) {
    const from = Math.min(wav.frames, Math.round(audioTimeAtFrame(track, fps, frame) * wav.sampleRate));
    if (from >= wav.frames) {
      if (open) swaps.push({ frame, assetId: closedAssetId });
      break;
    }
    const to = Math.min(wav.frames, Math.round(audioTimeAtFrame(track, fps, frame + 1) * wav.sampleRate));
    let sum = 0;
    for (let i = from; i < to; i += 1) {
      for (let channel = 0; channel < wav.channels; channel += 1) {
        const sample = pcmSample(wav, i, channel);
        sum += sample * sample;
      }
    }
    const rms = Math.sqrt(sum / ((to - from) * wav.channels));
    const next: boolean = rms >= (open ? 0.025 : 0.045);
    if (next !== open) swaps.push({ frame, assetId: next ? openAssetId : closedAssetId });
    open = next;
  }
  return swaps;
}

/** Linear resampling to Opus's 48 kHz clock, adding timeline silence and applying gain. */
export function renderOpusPcm(
  target: Float32Array,
  wav: PcmWav,
  track: ClipAudio,
  fps: number,
  start: number,
  fromSample: number,
): void {
  const timelineOffset = (start - track.startFrame) / fps;
  for (let i = 0; i < target.length / wav.channels; i += 1) {
    const timelineTime = timelineOffset + (fromSample + i) / OPUS_SAMPLE_RATE;
    const at = (track.offsetSeconds + Math.max(0, timelineTime)) * wav.sampleRate;
    const left = Math.floor(at);
    for (let channel = 0; channel < wav.channels; channel += 1) {
      let mixed = 0;
      if (timelineTime >= -1e-10 && left >= 0 && left < wav.frames) {
        let sample = pcmSample(wav, left, channel);
        if (at !== left && left + 1 < wav.frames) sample += (pcmSample(wav, left + 1, channel) - sample) * (at - left);
        mixed = sample * track.gain;
      }
      target[i * wav.channels + channel] = mixed;
    }
  }
}
