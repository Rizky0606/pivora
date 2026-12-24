import {
  AudioSample, AudioSampleSource, canEncodeAudio, canEncodeVideo, EncodedPacket, EncodedVideoPacketSource,
  Output, StreamTarget, WebMOutputFormat,
} from 'mediabunny';
import { OPUS_SAMPLE_RATE, renderOpusPcm } from './audioMedia';
import type { MotionEncoder, MotionEncoderOptions } from './motionEncoder';

const BITS_PER_PIXEL_FRAME = { compact: 0.045, balanced: 0.1, high: 0.22 };
const PAGE_BYTES = 256 * 1024;
const OPUS_BLOCK_FRAMES = OPUS_SAMPLE_RATE / 50;

/** API presence only. Codec, dimensions and frame rate are checked for each export. */
export function webmRuntimeAvailable(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoEncoder.isConfigSupported === 'function'
    && typeof VideoFrame !== 'undefined' && typeof WritableStream !== 'undefined';
}

function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  // The target is ES2022, so use the executor form rather than Promise.withResolvers.
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    void work.then(
      value => { signal.removeEventListener('abort', abort); resolve(value); },
      error => { signal.removeEventListener('abort', abort); reject(error); },
    );
  });
}

function copyChunk(chunk: EncodedVideoChunk) {
  const bytes = new Uint8Array(chunk.byteLength);
  chunk.copyTo(bytes);
  return bytes;
}

export async function createWebmEncoder(options: MotionEncoderOptions): Promise<MotionEncoder> {
  const { canvas, fps, transparent, quality, signal, maxBytes, audio } = options;
  signal.throwIfAborted();
  if (!webmRuntimeAvailable()) {
    throw new Error('Export WebM memerlukan WebCodecs (VideoEncoder) pada browser dan konteks yang aman.');
  }

  const audioBitrate = audio?.wav.channels === 2 ? 96_000 : 64_000;
  if (audio && !await abortable(canEncodeAudio('opus', {
    sampleRate: OPUS_SAMPLE_RATE, numberOfChannels: audio.wav.channels, bitrate: audioBitrate,
  }), signal)) {
    throw new Error('Browser tidak dapat mengenkode Opus. Bisukan audio klip untuk mengekspor WebM tanpa suara.');
  }

  const { width, height } = canvas;
  const bitrate = Math.round(Math.max(1_000_000, width * height * fps) * BITS_PER_PIXEL_FRAME[quality]);
  // Profile 0, 8-bit, with the level ceiling; the actual dimensions/rate are still probed.
  const candidates = [['vp9', 'vp09.00.62.08'], ['vp8', 'vp8']] as const;
  const settings = { width, height, alpha: 'discard', bitrate, bitrateMode: 'variable', latencyMode: 'quality' } as const;
  let selected: (typeof candidates)[number] | undefined;
  for (const candidate of candidates) {
    const [codec, fullCodecString] = candidate;
    if (await abortable(canEncodeVideo(codec, { ...settings, fullCodecString, frameRate: fps }), signal)) {
      selected = candidate;
      break;
    }
  }
  signal.throwIfAborted();
  if (!selected) {
    throw new Error(`Browser tidak mendukung encoding WebM VP9 atau VP8 untuk ${width} × ${height} pada ${fps} FPS. Coba ukuran atau FPS yang lebih kecil.`);
  }

  const alphaContext = transparent ? canvas.getContext('2d') : null;
  if (transparent && (!alphaContext || !alphaContext.getContextAttributes().alpha)) {
    throw new Error('Alpha WebM memerlukan canvas 2D dengan alpha aktif.');
  }

  // Preserve seeking and duration metadata: the muxer can patch earlier positions.
  // Pages avoid copying all preceding bytes on every growth or allocating the entire cap up front.
  const pages: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  const tooLarge = () => new Error(`Ukuran WebM melebihi batas ${maxBytes.toLocaleString('id-ID')} byte.`);
  const lifetime = new AbortController();
  const target = new StreamTarget(new WritableStream({
    write({ data, position }) {
      lifetime.signal.throwIfAborted();
      const end = position + data.byteLength;
      if (end > maxBytes) throw tooLarge();
      for (let cursor = 0; cursor < data.byteLength;) {
        const pageIndex = Math.floor(position / PAGE_BYTES);
        const offset = position % PAGE_BYTES;
        const count = Math.min(data.byteLength - cursor, PAGE_BYTES - offset);
        const page = pages[pageIndex] ?? (pages[pageIndex] = new Uint8Array(Math.min(PAGE_BYTES, maxBytes - pageIndex * PAGE_BYTES)));
        page.set(data.subarray(cursor, cursor + count), offset);
        cursor += count;
        position += count;
      }
      size = Math.max(size, end);
    },
  }));
  const output = new Output({ format: new WebMOutputFormat(), target });
  const [codec, fullCodecString] = selected;
  const source = new EncodedVideoPacketSource(codec);
  output.addVideoTrack(source, { frameRate: fps, canBeTransparent: transparent });

  let colorEncoder: VideoEncoder | undefined;
  let alphaEncoder: VideoEncoder | undefined;
  let color: { chunk: EncodedVideoChunk; meta?: EncodedVideoChunkMetadata } | undefined;
  let alpha: EncodedVideoChunk | undefined;
  let alphaPixels: Uint8Array<ArrayBuffer> | undefined;
  let packetBytes = 0;
  let done = false;
  let audioSource: AudioSampleSource | undefined;
  let audioPcm: Float32Array<ArrayBuffer> | undefined;
  let audioCursor = 0;
  const audioEnd = audio ? Math.round(audio.count * OPUS_SAMPLE_RATE / fps) : 0;
  const closeCodecs = () => {
    if (colorEncoder && colorEncoder.state !== 'closed') colorEncoder.close();
    if (alphaEncoder && alphaEncoder.state !== 'closed') alphaEncoder.close();
    color = undefined;
    alpha = undefined;
    alphaPixels = undefined;
  };
  const stop = (reason: unknown) => {
    if (done || lifetime.signal.aborted) return;
    lifetime.abort(reason);
    signal.removeEventListener('abort', onAbort);
    closeCodecs();
    pages.length = 0;
    void output.cancel().catch(() => {});
  };
  const onAbort = () => stop(signal.reason);
  const config: VideoEncoderConfig = { ...settings, codec: fullCodecString, framerate: fps };
  signal.addEventListener('abort', onAbort, { once: true });

  function takeColor() {
    const result = color;
    color = undefined;
    if (!result) throw new Error('Encoder WebM tidak menghasilkan frame video.');
    return result;
  }

  function takeAlpha() {
    const result = alpha;
    alpha = undefined;
    if (!result) throw new Error('Encoder WebM tidak menghasilkan frame alpha.');
    return result;
  }

  function count(byteLength: number) {
    packetBytes += byteLength;
    if (packetBytes > maxBytes) {
      stop(tooLarge());
      return false;
    }
    return true;
  }

  try {
    if (audio) {
      audioPcm = new Float32Array(OPUS_BLOCK_FRAMES * audio.wav.channels);
      audioSource = new AudioSampleSource({
        codec: 'opus',
        bitrate: audioBitrate,
        onEncodedPacket: (packet) => { count(packet.byteLength); },
      });
      output.addAudioTrack(audioSource);
    }
    colorEncoder = new VideoEncoder({
      output: (chunk, meta) => { if (count(chunk.byteLength)) color = { chunk, meta }; },
      error: stop,
    });
    colorEncoder.configure(config);
    if (alphaContext) {
      alphaEncoder = new VideoEncoder({
        output: chunk => { if (count(chunk.byteLength)) alpha = chunk; },
        error: error => stop(new Error('Browser gagal mengenkode alpha WebM.', { cause: error })),
      });
      alphaEncoder.configure(config);
    }
    await abortable(output.start(), lifetime.signal);
  } catch (error) {
    stop(error);
    throw error;
  }

  function submit(encoder: VideoEncoder, frame: VideoFrame, keyFrame: boolean) {
    try {
      encoder.encode(frame, { keyFrame });
    } finally {
      frame.close();
    }
    return abortable(encoder.flush(), lifetime.signal);
  }

  return {
    async addFrame(index) {
      lifetime.signal.throwIfAborted();
      const timestamp = index / fps;
      const duration = 1 / fps;
      const init = { timestamp: Math.round(timestamp * 1e6), duration: Math.round(duration * 1e6) };
      try {
        // Snapshot straight RGB and alpha together, before any await can let the canvas change.
        const rgba = alphaContext?.getImageData(0, 0, width, height).data;
        const colorFrame = rgba
          ? new VideoFrame(rgba, { ...init, format: 'RGBX', codedWidth: width, codedHeight: height })
          : new VideoFrame(canvas, { ...init, alpha: 'discard' });
        // One frame in flight keeps native and muxer queues bounded and lets abort close either encoder immediately.
        await submit(colorEncoder!, colorFrame, index % Math.max(1, Math.round(fps * 2)) === 0);
        lifetime.signal.throwIfAborted();
        const { chunk, meta } = takeColor();
        let sideData: { alpha: Uint8Array<ArrayBuffer> } | undefined;
        if (rgba && alphaEncoder) {
          const lumaLength = width * height;
          if (!alphaPixels) {
            alphaPixels = new Uint8Array(lumaLength + 2 * Math.ceil(width / 2) * Math.ceil(height / 2));
            alphaPixels.fill(128, lumaLength);
          }
          // WebM stores the alpha mask as a second video bitstream, using full-range luma.
          for (let i = 0; i < lumaLength; i++) alphaPixels[i] = rgba[i * 4 + 3]!;
          const frame = new VideoFrame(alphaPixels, {
            ...init,
            format: 'I420',
            codedWidth: width,
            codedHeight: height,
            colorSpace: { fullRange: true, matrix: 'bt709', primaries: 'bt709', transfer: 'bt709' },
          });
          // An alpha delta frame cannot accompany a color seek point.
          await submit(alphaEncoder, frame, chunk.type === 'key');
          lifetime.signal.throwIfAborted();
          sideData = { alpha: copyChunk(takeAlpha()) };
        }
        const packet = new EncodedPacket(copyChunk(chunk), chunk.type, timestamp, duration, index, undefined, sideData);
        await abortable(source.add(packet, meta), lifetime.signal);
        if (audio && audioSource && audioPcm) {
          // Keep the streams interleaved; never allocate PCM for the entire export.
          const boundary = Math.min(audioEnd, Math.round((index + 1) * OPUS_SAMPLE_RATE / fps));
          while (audioCursor < boundary) {
            const frames = Math.min(OPUS_BLOCK_FRAMES, audioEnd - audioCursor);
            const data = frames === OPUS_BLOCK_FRAMES ? audioPcm : audioPcm.subarray(0, frames * audio.wav.channels);
            renderOpusPcm(data, audio.wav, audio.track, fps, audio.start, audioCursor);
            const sample = new AudioSample({
              data, format: 'f32', numberOfChannels: audio.wav.channels,
              sampleRate: OPUS_SAMPLE_RATE, timestamp: audioCursor / OPUS_SAMPLE_RATE,
            });
            try {
              await abortable(audioSource.add(sample), lifetime.signal);
            } catch (error) {
              lifetime.signal.throwIfAborted();
              throw new Error('Gagal mengenkode audio Opus. Bisukan audio klip untuk mengekspor tanpa suara.', { cause: error });
            } finally {
              sample.close();
            }
            audioCursor += frames;
          }
        }
      } catch (error) {
        stop(error);
        throw error;
      }
    },
    async finish() {
      lifetime.signal.throwIfAborted();
      closeCodecs();
      try {
        await abortable(output.finalize(), lifetime.signal);
        lifetime.signal.throwIfAborted();
        if (size > maxBytes) throw tooLarge();
        const tail = pages.pop();
        const parts = tail ? [...pages, tail.subarray(0, size - pages.length * PAGE_BYTES)] : pages;
        const blob = new Blob(parts, { type: 'video/webm' });
        pages.length = 0;
        done = true;
        signal.removeEventListener('abort', onAbort);
        return blob;
      } catch (error) {
        stop(error);
        throw error;
      }
    },
    dispose() {
      stop(new DOMException('Export WebM dibatalkan.', 'AbortError'));
    },
  };
}
