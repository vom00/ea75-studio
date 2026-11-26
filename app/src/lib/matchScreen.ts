// "Match screen": the main colours of the animation last loaded in the screen editor, for laying over the keys.
// The keyboard can't send its screen back, so this always works from the editor's frames.
import { hexToRgb, oklabToRgb, rgbToHex, rgbToHsv, rgbToOklab } from './color.ts';

export interface MatchOptions {
  /** How many colours to return, 12–20. */
  count?: number;
  /** Colours closer than this in OKLab merge into one (near-duplicates). */
  merge?: number;
  /** Upper bound on pixels read across all frames, so long GIFs stay quick. */
  maxSamples?: number;
}

/** True for pixels that carry no colour worth matching: near-black, or near-white and grey. */
export function skipPixel(r: number, g: number, b: number): boolean {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max < 36) return true; // near-black (HSV value under about 14%)
  const s = max === 0 ? 0 : (max - min) / max;
  return max > 235 && s < 0.12; // near-white
}

type Lab = [number, number, number];
const dist = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * The animation's main colours, most used first, 12–20 of them. Pixels are binned (4 bits per channel) across every
 * frame, near-black and near-white are skipped, and bins closer than `merge` in OKLab are merged (weighted by use).
 * When the animation has fewer distinct colours than asked for, lighter and darker steps of the most used ones fill
 * the list, so a two-colour GIF still gives a full set.
 */
export function matchColors(frames: readonly { rgba: Uint8ClampedArray }[], opts: MatchOptions = {}): string[] {
  const count = Math.max(12, Math.min(20, Math.round(opts.count ?? 16)));
  const merge = opts.merge ?? 0.06;
  const maxSamples = opts.maxSamples ?? 240_000;
  const totalPx = frames.reduce((n, f) => n + f.rgba.length / 4, 0);
  const stride = Math.max(1, Math.floor(totalPx / maxSamples));

  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (const f of frames) {
    const d = f.rgba;
    for (let i = 0; i < d.length; i += 4 * stride) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      if (d[i + 3] < 128 || skipPixel(r, g, b)) continue;
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const bin = bins.get(key);
      if (bin) { bin.n++; bin.r += r; bin.g += g; bin.b += b; } else bins.set(key, { n: 1, r, g, b });
    }
  }

  // Merge near-duplicates, biggest bins first.
  const groups: { lab: Lab; n: number }[] = [];
  for (const bin of [...bins.values()].sort((a, b) => b.n - a.n)) {
    const lab = rgbToOklab({ r: bin.r / bin.n, g: bin.g / bin.n, b: bin.b / bin.n });
    const near = groups.find((g) => dist(g.lab, lab) < merge);
    if (near) {
      const t = bin.n / (near.n + bin.n);
      near.lab = [near.lab[0] + (lab[0] - near.lab[0]) * t, near.lab[1] + (lab[1] - near.lab[1]) * t, near.lab[2] + (lab[2] - near.lab[2]) * t];
      near.n += bin.n;
    } else groups.push({ lab, n: bin.n });
  }
  groups.sort((a, b) => b.n - a.n);
  // Every colour is judged by the hex it will really be (out-of-gamut steps clamp), and kept only if it stands apart
  // from the ones already chosen.
  const out: { hex: string; lab: Lab }[] = [];
  const offer = (lab: Lab, gap: number) => {
    const hex = rgbToHex(clampRgb(oklabToRgb(lab)));
    const real = rgbToOklab(hexToRgb(hex)!);
    if (out.every((o) => dist(o.lab, real) >= gap)) out.push({ hex, lab: real });
  };
  for (const g of groups) { if (out.length >= count) break; offer(g.lab, merge * 0.6); }

  // Pad thin animations with lighter and darker steps of their main colours.
  for (let step = 1; out.length < count && out.length > 0 && step <= 6; step++) {
    const base = out.slice(0, Math.min(out.length, 6)).map((o) => o.lab);
    for (const lab of base) {
      for (const dl of [0.07 * step, -0.07 * step]) {
        if (out.length >= count) break;
        const L = lab[0] + dl;
        if (L < 0.3 || L > 0.95) continue;
        offer([L, lab[1], lab[2]], merge * 0.6);
      }
    }
  }
  return out.map((o) => o.hex);
}

const clampRgb = (c: { r: number; g: number; b: number }) => ({ r: clamp255(c.r), g: clamp255(c.g), b: clamp255(c.b) });
const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

/** Sorted by hue for showing as swatches (greys last). */
export const byHue = (colors: readonly string[]) =>
  [...colors].sort((a, b) => {
    const p = rgbToHsv(hexToRgb(a)!), q = rgbToHsv(hexToRgb(b)!);
    return (p.s < 0.1 ? 400 : p.h) - (q.s < 0.1 ? 400 : q.h);
  });

/** A short fingerprint of a set of frames, to notice when a different animation was loaded. */
export const framesKey = (frames: readonly { id: string }[]) => frames.map((f) => f.id).join(',');
