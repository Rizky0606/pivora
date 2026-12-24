import { drawScene, type ImageSource } from "./canvasRenderer";
import { validateMotionExport, type MotionFormat } from "./exportLimits";
import { activeClip, type ClipAudio, type ProjectDoc } from "./model";
import { api } from "./api";
import type { PcmWav } from "./audioMedia";
import { createGifEncoder } from "./gifExport";
import { createWebmEncoder } from "./webmExport";

export type ExportQuality = "compact" | "balanced" | "high";
export type MotionEncoderOptions = {
  canvas: HTMLCanvasElement;
  fps: number;
  loop: boolean;
  transparent: boolean;
  quality: ExportQuality;
  signal: AbortSignal;
  maxBytes: number;
  audio?: { wav: PcmWav; track: ClipAudio; start: number; count: number };
};
export interface MotionEncoder {
  addFrame(index: number): Promise<void>;
  finish(): Promise<Blob>;
  dispose(): void;
}

export async function encodeMotion(options: {
  kind: MotionFormat;
  doc: ProjectDoc;
  images: Map<string, ImageSource>;
  start: number;
  count: number;
  scale: number;
  loop: boolean;
  quality: ExportQuality;
  matte: string | null;
  signal: AbortSignal;
  onProgress: (processed: number) => void;
}): Promise<Blob> {
  const { kind, doc, images, start, count, scale, loop, quality, matte, signal, onProgress } = options;
  const width = Math.max(1, Math.round(doc.width * scale));
  const height = Math.max(1, Math.round(doc.height * scale));
  const { maxBytes } = validateMotionExport(kind, width, height, count);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  let encoder: MotionEncoder | undefined;
  try {
    const ctx = canvas.getContext("2d", kind === "gif" ? { willReadFrequently: true } : undefined);
    if (!ctx) throw new Error("Canvas 2D tidak tersedia.");
    const settings: MotionEncoderOptions = { canvas, fps: doc.fps, loop, quality, signal, maxBytes, transparent: !doc.background && matte === null };
    signal.throwIfAborted();
    const track = kind === "webm" ? activeClip(doc).audio : undefined;
    if (track && !track.muted) {
      const asset = doc.audioAssets?.find((item) => item.id === track.assetId);
      if (!asset) throw new Error("Aset WAV klip tidak ditemukan; impor ulang atau bisukan audio.");
      const wav = await api.readAudio(asset.blobKey);
      if (wav.duration !== asset.duration) throw new Error("Durasi file WAV berubah; impor ulang atau bisukan audio.");
      settings.audio = { wav, track, start, count };
    }
    signal.throwIfAborted();
    encoder = kind === "gif" ? createGifEncoder(settings) : await createWebmEncoder(settings);
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      onProgress(i);
      ctx.resetTransform();
      if (matte !== null && !doc.background) {
        ctx.fillStyle = matte;
        ctx.fillRect(0, 0, width, height);
      } else ctx.clearRect(0, 0, width, height);
      ctx.scale(scale, scale);
      drawScene(ctx, doc, start + i, images, { onionSkin: false, onionOpacity: 0, background: true });
      await encoder.addFrame(i);
      // WebCodecs may accept frames synchronously while the encoder queue has room.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    signal.throwIfAborted();
    onProgress(count);
    const file = await encoder.finish();
    signal.throwIfAborted();
    return file;
  } finally {
    encoder?.dispose();
    canvas.width = canvas.height = 0;
  }
}
