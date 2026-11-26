import { describe, expect, it } from 'vitest';
import { fitFrames, framesHash } from '../src/lib/screenLibrary.ts';

const mk = (n: number, delay: number) => Array.from({ length: n }, (_, i) => ({ rgba: new Uint8ClampedArray([i, 0, 0, 255]), delay }));
const total = (f: { delay: number }[]) => f.reduce((s, x) => s + x.delay, 0);

describe('fitFrames', () => {
  it('leaves short animations alone', () => {
    const f = mk(10, 100);
    expect(fitFrames(f, 141)).toEqual(f);
  });
  it('keeps 141 evenly spaced frames and about the same length in time', () => {
    const f = mk(188, 40);
    const out = fitFrames(f, 141);
    expect(out).toHaveLength(141);
    expect(out[0].rgba[0]).toBe(0);
    expect(Math.abs(total(out) - total(f))).toBeLessThanOrEqual(141 * 2);
  });
});

describe('framesHash', () => {
  it('differs by repeat and by pixels', () => {
    const f = mk(3, 100);
    expect(framesHash(f, 1)).not.toBe(framesHash(f, 2));
    expect(framesHash(f, 1)).not.toBe(framesHash(mk(4, 100), 1));
    expect(framesHash(f, 1)).toBe(framesHash(mk(3, 100), 1));
  });
  it('sees a one-pixel edit anywhere in a full frame', () => {
    const frame = () => [{ rgba: new Uint8ClampedArray(135 * 240 * 4).fill(40), delay: 100 }];
    const base = framesHash(frame(), 1);
    for (const at of [0, 1, 7, 4097, 135 * 240 * 4 - 2]) {
      const f = frame();
      f[0].rgba[at] = 41;
      expect(framesHash(f, 1)).not.toBe(base);
    }
  });
});
