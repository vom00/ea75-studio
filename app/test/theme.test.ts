// Phase 3b helpers: theme shades and layouts, and matching colours from the screen animation.
import { describe, expect, it } from 'vitest';
import { hexToRgb, rgbToHsv } from '../src/lib/color.ts';
import { DISTINCT, NEIGHBOURS, THEME_LAYOUTS, THEME_PRESETS, distinctCount, equalNeighbours, handPainted, layOut, themeFromColor, themeShades, withFloor } from '../src/lib/theme.ts';
import { matchColors, skipPixel } from '../src/lib/matchScreen.ts';
import { KEYS } from '../src/protocol/layout.ts';

const hueOf = (hex: string) => rgbToHsv(hexToRgb(hex)!).h;
const hueGap = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

describe('theme shades', () => {
  it('has the eight presets the brief asks for', () => {
    expect(THEME_PRESETS.map((t) => t.name)).toEqual(['Red', 'Purple', 'Blue', 'Green', 'Orange', 'Pink', 'Ice', 'Sunset']);
  });

  for (const spec of THEME_PRESETS) {
    it(`${spec.name}: at least 10 distinct shades within ±${spec.spread}°, at every variety and floor`, () => {
      for (const variety of [0, 0.5, 1]) {
        for (const floor of [0, 0.4, 0.8]) {
          const shades = themeShades(spec, variety, floor);
          expect(shades.length).toBeGreaterThanOrEqual(10);
          expect(distinctCount(shades)).toBe(shades.length);
          for (const s of shades) {
            const hsv = rgbToHsv(hexToRgb(s)!);
            if (hsv.s > 0.05) expect(hueGap(hsv.h, spec.hue)).toBeLessThanOrEqual(30.5);
            expect(hsv.v).toBeGreaterThanOrEqual(floor - 0.01);
          }
        }
      }
    });
  }

  it('more variety spreads the hues wider', () => {
    const blue = THEME_PRESETS.find((t) => t.id === 'blue')!;
    const span = (v: number) => { const h = themeShades(blue, v, 0.3).map(hueOf); return Math.max(...h) - Math.min(...h); };
    expect(span(1)).toBeGreaterThan(span(0) + 10);
  });

  it('a custom theme from a picked colour also gives 10+ distinct shades', () => {
    const t = themeFromColor('#1fb5a3', 'Teal', 'x');
    const shades = themeShades(t, 0.5, 0.35);
    expect(shades.length).toBeGreaterThanOrEqual(10);
    expect(distinctCount(shades)).toBe(shades.length);
  });

  it('the brightness floor raises dim colours and keeps hue', () => {
    const out = withFloor('#330000', 0.6);
    expect(rgbToHsv(hexToRgb(out)!).v).toBeCloseTo(0.6, 1);
    expect(hueOf(out)).toBeCloseTo(0, 0);
    expect(withFloor('#000000', 0.6)).toBe('#000000');
  });
});

describe('theme layout', () => {
  const shades = themeShades(THEME_PRESETS[0], 0.6, 0.35);

  it('every key has neighbours, and touching is symmetric', () => {
    for (const k of KEYS) {
      const ns = NEIGHBOURS.get(k.led)!;
      expect(ns.length).toBeGreaterThan(0);
      for (const n of ns) expect(NEIGHBOURS.get(n)).toContain(k.led);
    }
  });

  for (const { value } of THEME_LAYOUTS) {
    it(`${value}: colours all 80 keys and no touching keys match, for 20 shuffles`, () => {
      for (let seed = 1; seed <= 20; seed++) {
        const c = layOut(shades, value, seed);
        expect(Object.keys(c)).toHaveLength(KEYS.length);
        expect(equalNeighbours(c)).toEqual([]);
      }
    });
  }

  it('Shuffle changes the layout; the same seed gives the same layout', () => {
    expect(layOut(shades, 'mixed', 3)).toEqual(layOut(shades, 'mixed', 3));
    expect(layOut(shades, 'mixed', 3)).not.toEqual(layOut(shades, 'mixed', 4));
  });

  it('row gradient runs dark to light down the board', () => {
    const c = layOut(shades, 'rows', 1);
    const L = (hex: string) => { const { r, g, b } = hexToRgb(hex)!; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const rowMean = (row: number) => { const ks = KEYS.filter((k) => k.row === row); return ks.reduce((s, k) => s + L(c[k.led]), 0) / ks.length; };
    expect(rowMean(5)).toBeGreaterThan(rowMean(0));
  });

  it('locked keys keep their colour and their neighbours avoid it', () => {
    const keep = { 39: '#123456', 40: '#abcdef' };
    const c = layOut(shades, 'mixed', 5, keep);
    expect(c[39]).toBe('#123456');
    expect(c[40]).toBe('#abcdef');
    for (const n of NEIGHBOURS.get(39)!) if (n !== 40) expect(c[n]).not.toBe('#123456');
  });

  it('hand-painted keys are the ones the last theme did not set', () => {
    const last = { 1: '#ff0000', 2: '#00ff00' };
    expect(handPainted({ 1: '#ff0000', 2: '#0000ff', 3: '#ffffff', 4: '#000000' }, last)).toEqual({ 2: '#0000ff', 3: '#ffffff' });
    expect(handPainted({ 1: '#ff0000' }, null)).toEqual({ 1: '#ff0000' });
  });
});

describe('match screen', () => {
  const frame = (fill: (x: number, y: number) => [number, number, number]) => {
    const rgba = new Uint8ClampedArray(135 * 240 * 4);
    for (let y = 0; y < 240; y++) for (let x = 0; x < 135; x++) { const [r, g, b] = fill(x, y); rgba.set([r, g, b, 255], (y * 135 + x) * 4); }
    return { rgba };
  };

  it('skips near-black and near-white', () => {
    expect(skipPixel(10, 12, 8)).toBe(true);
    expect(skipPixel(250, 250, 248)).toBe(true);
    expect(skipPixel(250, 40, 40)).toBe(false);
  });

  it('finds the colours of every frame, merges near-duplicates, and returns 12–20', () => {
    // Frame 1: red and blue halves with slight noise; frame 2: green, plus black and white that must be ignored.
    const f1 = frame((x, y) => (x < 67 ? [230 + (y % 3), 30, 30] : [30, 60, 230 + (x % 2)]));
    const f2 = frame((_x, y) => (y < 80 ? [0, 0, 0] : y < 160 ? [40, 210, 70] : [255, 255, 255]));
    const out = matchColors([f1, f2], { count: 16 });
    expect(out.length).toBeGreaterThanOrEqual(12);
    expect(out.length).toBeLessThanOrEqual(20);
    const near = (target: [number, number, number]) => out.some((h) => { const c = hexToRgb(h)!; return Math.hypot(c.r - target[0], c.g - target[1], c.b - target[2]) < 40; });
    expect(near([231, 30, 30])).toBe(true);
    expect(near([30, 60, 230])).toBe(true);
    expect(near([40, 210, 70])).toBe(true);
    // No near-black or near-white made it in.
    for (const h of out) { const c = hexToRgb(h)!; expect(skipPixel(c.r, c.g, c.b)).toBe(false); }
    // The three real colours come first, each once (the noise merged).
    const firstThree = out.slice(0, 3).map((h) => hexToRgb(h)!);
    expect(new Set(firstThree.map((c) => (c.r > 150 ? 'r' : c.g > 150 ? 'g' : 'b'))).size).toBe(3);
  });

  it('the shades it returns are distinct', () => {
    const f = frame((x) => [Math.round((x / 134) * 255), 120, 200]);
    const out = matchColors([f], { count: 20 });
    expect(distinctCount(out)).toBe(out.length);
    expect(DISTINCT).toBeGreaterThan(0);
  });
});
