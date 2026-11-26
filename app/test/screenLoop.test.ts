import { describe, expect, it } from 'vitest';
import { LCD, buildBlob } from '../src/lib/lcdBlob.ts';
import { formatDuration, loopMs, maxRepeats, repeated, uploadPages } from '../src/lib/screenLoop.ts';

const frame = (v: number, delay = 100) => ({ rgba: new Uint8ClampedArray(LCD.W * LCD.H * 4).fill(v), delay });

describe('screen loop repeats', () => {
  it('fits as many repeats as the 141-frame slot allows', () => {
    expect(maxRepeats(0)).toBe(1);
    expect(maxRepeats(6)).toBe(23); // 138 frames
    expect(maxRepeats(70)).toBe(2);
    expect(maxRepeats(71)).toBe(1);
    expect(maxRepeats(141)).toBe(1);
  });

  it('repeats the frames in order and caps to what fits', () => {
    expect(repeated([1, 2, 3], 1)).toEqual([1, 2, 3]);
    expect(repeated([1, 2, 3], 3)).toEqual([1, 2, 3, 1, 2, 3, 1, 2, 3]);
    expect(repeated([1, 2, 3], 999)).toHaveLength(141);
    expect(repeated(Array.from({ length: 100 }, (_, i) => i), 5)).toHaveLength(100);
  });

  it('a repeated upload is the same frames one after another, with every delay in the header', () => {
    const frames = [frame(0), frame(255, 250)];
    const once = buildBlob(frames, false);
    const thrice = buildBlob(repeated(frames, 3), false);
    expect(thrice[0]).toBe(6);
    expect([...thrice.subarray(1, 7)]).toEqual([50, 125, 50, 125, 50, 125]);
    expect(thrice[7]).toBe(0xff);
    const bytes = LCD.W * LCD.H * 2;
    for (let i = 0; i < 6; i++) {
      expect(thrice.subarray(LCD.HEADER + i * bytes, LCD.HEADER + (i + 1) * bytes)).toEqual(once.subarray(LCD.HEADER + (i % 2) * bytes, LCD.HEADER + (i % 2 + 1) * bytes));
    }
    expect(thrice.length).toBe(uploadPages(6) * 4096);
  });

  it('loop length and durations read plainly', () => {
    expect(loopMs(repeated([frame(0)], 6))).toBe(600);
    expect(formatDuration(0.6)).toBe('0.6 s');
    expect(formatDuration(17.1)).toBe('17 s');
    expect(formatDuration(160)).toBe('2.7 min');
  });
});
