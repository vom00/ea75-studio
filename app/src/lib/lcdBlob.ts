// Screen (TFT) upload encoding, kept free of DOM and React so the CLI and tests can use it.
// Blob layout (PROTOCOL.md §4.4, CAPTURE): [0] frame count, [1..n] delay per frame in 2 ms units, the rest of the
// 256-byte header FF, then the frames as RGB565 little-endian, 135 wide, rows top-down, padded with FF to whole 4 KiB
// pages. Matches the official app's upload byte for byte (test/lib.test.ts).
import { PAGE_LEN } from '../protocol/constants.ts';

export const LCD = { W: 135, H: 240, HEADER: 256, MAX_FRAMES: 141, MIN_DELAY: 30, MAX_DELAY: 500, DEFAULT_DELAY: 100 } as const;
const PIXELS = LCD.W * LCD.H;

export const clampDelay = (ms: number) => Math.min(LCD.MAX_DELAY, Math.max(LCD.MIN_DELAY, Math.round(ms / 2) * 2));

/** Quantizes to RGB565 levels (optionally Floyd-Steinberg dithered). Returns RGBA of what the screen will show. */
export function quantize565(rgba: Uint8ClampedArray, dither: boolean, w: number = LCD.W, h: number = LCD.H): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length);
  const err = dither ? new Float32Array(w * h * 3) : null;
  const levels = [31, 63, 31];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      for (let c = 0; c < 3; c++) {
        const v = rgba[p * 4 + c] + (err ? err[p * 3 + c] : 0);
        const n = levels[c];
        const q = Math.round((Math.min(255, Math.max(0, v)) / 255) * n);
        const shown = Math.round((q * 255) / n);
        out[p * 4 + c] = shown;
        if (err) {
          const e = v - shown;
          if (x + 1 < w) err[(p + 1) * 3 + c] += (e * 7) / 16;
          if (y + 1 < h) {
            if (x > 0) err[(p + w - 1) * 3 + c] += (e * 3) / 16;
            err[(p + w) * 3 + c] += (e * 5) / 16;
            if (x + 1 < w) err[(p + w + 1) * 3 + c] += e / 16;
          }
        }
      }
      out[p * 4 + 3] = 255;
    }
  }
  return out;
}

/** RGB565 little-endian bytes from RGBA (already quantized or not; values are truncated to 5/6/5 bits). */
export function packRgb565(rgba: Uint8ClampedArray): Uint8Array {
  const out = new Uint8Array((rgba.length / 4) * 2);
  for (let p = 0, o = 0; p < rgba.length; p += 4, o += 2) {
    const v = ((rgba[p] & 0xf8) << 8) | ((rgba[p + 1] & 0xfc) << 3) | (rgba[p + 2] >> 3);
    out[o] = v & 0xff;
    out[o + 1] = v >> 8;
  }
  return out;
}

/** The upload blob for op 0x72. */
export function buildBlob(frames: readonly { rgba: Uint8ClampedArray; delay: number }[], dither: boolean): Uint8Array {
  if (frames.length === 0) throw new Error('Add at least one frame');
  if (frames.length > LCD.MAX_FRAMES) throw new Error(`The screen holds at most ${LCD.MAX_FRAMES} frames`);
  const frameBytes = PIXELS * 2;
  const payload = LCD.HEADER + frames.length * frameBytes;
  const blob = new Uint8Array(Math.ceil(payload / PAGE_LEN) * PAGE_LEN).fill(0xff);
  blob[0] = frames.length;
  frames.forEach((f, i) => {
    blob[1 + i] = Math.min(255, Math.max(1, Math.round(clampDelay(f.delay) / 2)));
    // Round to the nearest 565 level before packing, so the bytes match what quantize565 shows.
    blob.set(packRgb565(quantize565(f.rgba, dither)), LCD.HEADER + i * frameBytes);
  });
  return blob;
}
