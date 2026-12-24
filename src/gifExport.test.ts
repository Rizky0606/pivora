import { describe, expect, it } from 'vitest';
import { createGifFrameCodec } from './gifCodec';
import type { GifFrameRequest } from './gifCodec';
import { gifFrameTiming } from './gifExport';

function frame(overrides: Partial<GifFrameRequest> = {}): GifFrameRequest {
  return {
    rgba: new Uint8Array([0, 0, 0, 128, 255, 0, 255, 127]).buffer,
    width: 2, height: 1, first: true, delay: 40, transparent: true, loop: false,
    quality: 'balanced', byteBudget: 1024,
    ...overrides,
  };
}

describe('GIF export', () => {
  it('rounds cumulative timestamps without accumulating frame delay error', () => {
    const delay24 = gifFrameTiming(24);
    const delay30 = gifFrameTiming(30);
    expect(Array.from({ length: 6 }, (_, i) => delay24(i))).toEqual([40, 40, 50, 40, 40, 40]);
    expect(Array.from({ length: 6 }, (_, i) => delay30(i))).toEqual([30, 40, 30, 30, 40, 30]);
    expect(gifFrameTiming(50)(17)).toBe(20);
    expect(() => gifFrameTiming(60)).toThrow(/50 FPS/);
  });

  it('reserves index zero for alpha without making opaque black transparent', () => {
    const encode = createGifFrameCodec();
    const bytes = new Uint8Array(encode(frame()));
    expect(new TextDecoder().decode(bytes.subarray(0, 6))).toBe('GIF89a');
    expect([...bytes.subarray(6, 10)]).toEqual([2, 0, 1, 0]); // logical width, height
    expect(bytes[11]).toBe(0); // background index
    expect([...bytes.subarray(13, 19)]).toEqual([0, 0, 0, 0, 0, 0]); // reserved and opaque black entries
    expect([...bytes.subarray(19, 27)]).toEqual([0x21, 0xf9, 4, 9, 4, 0, 0, 0]); // disposal 2, transparent, 4cs
    expect(bytes[27]).toBe(0x2c);
    expect(bytes[37]).toBe(2); // minimum LZW code size, so initial codes are 3 bits
    const codes = bytes[39]! | (bytes[40]! << 8);
    expect([codes & 7, (codes >> 3) & 7, (codes >> 6) & 7]).toEqual([4, 1, 0]);

    const next = new Uint8Array(encode(frame({ first: false, delay: 30, rgba: new ArrayBuffer(8) })));
    expect([...next.subarray(0, 8)]).toEqual([0x21, 0xf9, 4, 9, 3, 0, 0, 0]);
    expect(next[17]! & 0x80).toBe(0x80); // subsequent frame uses its own local table
  });

  it('writes the infinite loop extension for looping exports and enforces the byte budget', () => {
    const encode = createGifFrameCodec();
    const params = frame({ loop: true, transparent: false });
    const bytes = new Uint8Array(encode(params));
    expect(new TextDecoder().decode(bytes.subarray(22, 33))).toBe('NETSCAPE2.0');
    expect([...bytes.subarray(33, 38)]).toEqual([3, 1, 0, 0, 0]);
    expect(bytes[41]! & 1).toBe(0);
    expect(encode({ ...params, byteBudget: bytes.length }).byteLength).toBe(bytes.length);
    expect(() => encode({ ...params, byteBudget: bytes.length - 1 })).toThrow(/batas ekspor/);
  });
});
