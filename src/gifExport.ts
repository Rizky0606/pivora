import type { GifFrameRequest, GifFrameResponse } from './gifCodec';
import type { MotionEncoder, MotionEncoderOptions } from './motionEncoder';

export function gifFrameTiming(fps: number): (index: number) => number {
  // Delays shorter than two centiseconds can be interpreted as 100 ms by GIF players.
  const centiseconds = 100 / fps;
  if (!Number.isFinite(centiseconds) || centiseconds < 2 || centiseconds > 65535) {
    throw new Error("GIF memerlukan jeda 2–65.535 sentidetik per frame (maksimal 50 FPS).");
  }
  return (index) => (Math.round((index + 1) * centiseconds) - Math.round(index * centiseconds)) * 10;
}

export function createGifEncoder({ canvas, fps, loop, transparent, quality, signal, maxBytes }: MotionEncoderOptions): MotionEncoder {
  signal.throwIfAborted();
  const delayAt = gifFrameTiming(fps);
  const { width, height } = canvas;
  if (width < 1 || height < 1 || width > 65535 || height > 65535) throw new Error('Invalid GIF dimensions.');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not read the GIF export canvas.');

  const worker = new Worker(new URL('./gifExport.worker.ts', import.meta.url), { type: 'module' });
  const chunks: ArrayBuffer[] = [];
  let remaining = maxBytes - 1; // The final GIF trailer takes one byte.
  let pending: { resolve: () => void; reject: (error: unknown) => void } | undefined;
  let closed: { reason: unknown } | undefined;

  function close(reason: unknown) {
    if (closed) return;
    closed = { reason };
    signal.removeEventListener('abort', abort);
    worker.terminate();
    chunks.length = 0;
    pending?.reject(reason);
    pending = undefined;
  }

  function abort() {
    close(signal.reason);
  }

  worker.onmessage = ({ data }: MessageEvent<GifFrameResponse>) => {
    if (!pending) return;
    if ('error' in data) {
      close(new Error(data.error));
      return;
    }
    remaining -= data.bytes.byteLength;
    chunks.push(data.bytes);
    const { resolve } = pending;
    pending = undefined;
    resolve();
  };
  worker.onerror = (event) => close(event.error ?? new Error(event.message || 'The GIF encoder worker failed.'));
  worker.onmessageerror = () => close(new Error('Could not read the GIF encoder worker response.'));
  signal.addEventListener('abort', abort, { once: true });

  return {
    async addFrame(index) {
      if (closed) throw closed.reason;
      if (pending || index !== chunks.length) throw new Error('GIF export requires sequential frames.');
      try {
        const rgba = context.getImageData(0, 0, width, height).data.buffer;
        const request: GifFrameRequest = {
          rgba, width, height, first: index === 0, delay: delayAt(index), transparent, loop, quality,
          byteBudget: remaining,
        };
        await new Promise<void>((resolve, reject) => {
          pending = { resolve, reject };
          worker.postMessage(request, [rgba]);
        });
      } catch (error) {
        close(error);
        throw error;
      }
    },
    async finish() {
      if (closed) throw closed.reason;
      if (pending || !chunks.length) throw new Error('GIF export requires completed frames.');
      try {
        return new Blob([...chunks, new Uint8Array([0x3b])], { type: 'image/gif' });
      } finally {
        close(new Error('GIF export is closed.'));
      }
    },
    dispose() {
      close(new DOMException('GIF export was disposed.', 'AbortError'));
    },
  };
}
