import { createGifFrameCodec } from './gifCodec';
import type { GifFrameRequest, GifFrameResponse } from './gifCodec';

const worker = self as unknown as {
  onmessage: ((event: MessageEvent<GifFrameRequest>) => void) | null;
  postMessage(message: GifFrameResponse, transfer?: Transferable[]): void;
};
const encode = createGifFrameCodec();

worker.onmessage = ({ data }) => {
  try {
    const bytes = encode(data);
    worker.postMessage({ bytes }, [bytes]);
  } catch (error) {
    worker.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
