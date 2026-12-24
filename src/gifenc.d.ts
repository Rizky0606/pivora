declare module 'gifenc' {
  type Color = number[];
  type Pixels = Uint8Array | Uint8ClampedArray;

  export function quantize(pixels: Pixels, maxColors: number, options: { format: 'rgb444' }): Color[];
  export function applyPalette(pixels: Pixels, palette: Color[], format: 'rgb444'): Uint8Array;

  export function GIFEncoder(options: { auto: false; initialCapacity: number }): {
    reset(): void;
    bytes(): Uint8Array<ArrayBuffer>;
    writeHeader(): void;
    writeFrame(indices: Uint8Array, width: number, height: number, options: {
      first: boolean;
      palette: Color[];
      colorDepth: number;
      delay: number;
      repeat: number;
      transparent: boolean;
      transparentIndex: number;
      dispose: number;
    }): void;
    stream: {
      writeByte(byte: number): void;
      writeBytes(data: number[], offset?: number, length?: number): void;
      writeBytesView(data: Uint8Array, offset?: number, length?: number): void;
    };
  };

  const commonJsExports: {
    GIFEncoder: typeof GIFEncoder;
    quantize: typeof quantize;
    applyPalette: typeof applyPalette;
  };
  export default commonJsExports;
}
