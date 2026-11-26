// Two 135 x 240 test frames for checking the screen upload: four colored quadrants plus a white 20 x 20 corner mark,
// in pure colors that RGB565 holds exactly, so no rounding or dithering can change them. Frame 1 has the mark top-left,
// frame 2 bottom-right with the quadrant colors moved round. Used by cli/screen-test-image.ts (writes a GIF to import
// in the official app) and by the unit test that compares our upload with the official app's captured one.
export const W = 135, H = 240;
export const DELAYS = [100, 250] as const; // ms

type RGB = readonly [number, number, number];
const RED: RGB = [255, 0, 0], GREEN: RGB = [0, 255, 0], BLUE: RGB = [0, 0, 255], YELLOW: RGB = [255, 255, 0];
const WHITE: RGB = [255, 255, 255];
export const PALETTE: RGB[] = [RED, GREEN, BLUE, YELLOW, WHITE];

/** Palette index per pixel, row by row from the top-left. */
export function testIndices(frame: 0 | 1): Uint8Array {
  const quads = frame === 0 ? [0, 1, 2, 3] : [3, 2, 1, 0]; // TL TR BL BR
  const px = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const q = (y < H / 2 ? 0 : 2) + (x < 68 ? 0 : 1);
      const mark = frame === 0 ? x < 20 && y < 20 : x >= W - 20 && y >= H - 20;
      px[y * W + x] = mark ? 4 : quads[q];
    }
  }
  return px;
}

/** A third, clearly different picture for our own upload: bands red, green, blue, yellow from the top, white mark
 * top-left. If the screen shows red at the top with the mark in the top-left corner, rows and columns are as sent. */
export function bandsRgba(): Uint8ClampedArray {
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = x < 20 && y < 20 ? WHITE : PALETTE[Math.floor(y / (H / 4))];
      out.set(c, (y * W + x) * 4);
      out[(y * W + x) * 4 + 3] = 255;
    }
  }
  return out;
}

export function testRgba(frame: 0 | 1): Uint8ClampedArray {
  const idx = testIndices(frame);
  const out = new Uint8ClampedArray(W * H * 4);
  idx.forEach((i, p) => { out.set(PALETTE[i], p * 4); out[p * 4 + 3] = 255; });
  return out;
}
