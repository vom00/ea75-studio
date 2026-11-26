// Colour themes for the per-key table: a family of close shades (or the colours matched from the screen animation)
// laid out over the keys so no two touching keys share a colour.
// Single Off on the keyboard takes one colour and the rainbow flag only (PROTOCOL.md §4, row 13), so a theme is
// applied as per-key colours (mode 0x80 + the 04 23 table): the keys stay lit when pressed.
// No device code here; pages decide when to send.
import { BOARD_W, KEYS } from '../protocol/layout.ts';
import type { KeyDef } from '../protocol/layout.ts';
import { hexToRgb, hsvToRgb, rgbToHex, rgbToHsv, rgbToOklab } from './color.ts';
import { ZONES } from './zones.ts';

export type ThemeLayout = 'mixed' | 'rows' | 'columns' | 'zones';
export const THEME_LAYOUTS: { value: ThemeLayout; label: string }[] = [
  { value: 'mixed', label: 'Mixed' },
  { value: 'rows', label: 'Row gradient' },
  { value: 'columns', label: 'Column gradient' },
  { value: 'zones', label: 'Zones' },
];

/** A theme: a centre hue and how far shades may wander from it (half-range in degrees, 20–30). */
export interface ThemeSpec { id: string; name: string; hue: number; spread: number; sat: [number, number]; val: [number, number]; custom?: boolean }

export const THEME_PRESETS: readonly ThemeSpec[] = [
  { id: 'red', name: 'Red', hue: 356, spread: 22, sat: [0.72, 1], val: [0.62, 1] },
  { id: 'purple', name: 'Purple', hue: 276, spread: 24, sat: [0.5, 0.95], val: [0.6, 1] },
  { id: 'blue', name: 'Blue', hue: 222, spread: 24, sat: [0.55, 1], val: [0.62, 1] },
  { id: 'green', name: 'Green', hue: 128, spread: 26, sat: [0.55, 1], val: [0.55, 1] },
  { id: 'orange', name: 'Orange', hue: 28, spread: 20, sat: [0.78, 1], val: [0.7, 1] },
  { id: 'pink', name: 'Pink', hue: 328, spread: 22, sat: [0.4, 0.85], val: [0.72, 1] },
  { id: 'ice', name: 'Ice', hue: 196, spread: 22, sat: [0.1, 0.62], val: [0.7, 1] },
  { id: 'sunset', name: 'Sunset', hue: 14, spread: 30, sat: [0.65, 1], val: [0.62, 1] },
];

/** Smallest OKLab distance between two shades for them to count as different (about one just-noticeable step). */
export const DISTINCT = 0.03;

const rand = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const dist = (a: string, b: string) => {
  const p = rgbToOklab(hexToRgb(a)!), q = rgbToOklab(hexToRgb(b)!);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

/** Raises a colour's HSV value to at least `floor` (0–1), keeping hue and saturation. Black stays black. */
export function withFloor(hex: string, floor: number): string {
  const c = hexToRgb(hex);
  if (!c || floor <= 0) return hex;
  const v = rgbToHsv(c);
  return v.v >= floor || v.v === 0 ? hex : rgbToHex(hsvToRgb({ ...v, v: floor }));
}

/**
 * The shades of a theme: `count` (10–16) colours within ±spread° of its hue, all at least DISTINCT apart, none
 * darker than `floor` (0–0.8). `variety` (0–1) widens hue, saturation and value; even at 0 the hue range is ±10°
 * and the value range at least 0.2, which leaves room for ten distinct shades. Picked by farthest-point sampling
 * over a grid of candidates, so the shades spread as evenly as the range allows; `seed` jitters the grid.
 */
export function themeShades(spec: ThemeSpec, variety = 0.6, floor = 0.35, count = 12, seed = 1): string[] {
  const n = Math.max(10, Math.min(16, Math.round(count)));
  const v01 = Math.max(0, Math.min(1, variety));
  const fl = Math.max(0, Math.min(0.8, floor));
  const range = lerp(10, Math.max(20, Math.min(30, spec.spread)), v01);
  const sat: [number, number] = [lerp(Math.max(spec.sat[0], spec.sat[1] - 0.3), spec.sat[0], v01), spec.sat[1]];
  let lo = Math.max(fl, lerp(Math.min(0.72, spec.val[1] - 0.3), spec.val[0], v01));
  if (spec.val[1] - lo < 0.2) lo = Math.max(fl, spec.val[1] - 0.2);
  const val: [number, number] = [lo, spec.val[1]];
  const r = rand(seed * 7919 + 13);
  const H = 13, S = 5, V = 5;
  const cands: { hex: string; lab: [number, number, number] }[] = [];
  for (let i = 0; i < H; i++) for (let j = 0; j < S; j++) for (let k = 0; k < V; k++) {
    const jit = () => (seed === 1 ? 0 : (r() - 0.5) * 0.6);
    const dh = Math.max(-range, Math.min(range, (((i + jit()) / (H - 1)) * 2 - 1) * range));
    const sv = Math.max(0, Math.min(1, lerp(sat[0], sat[1], Math.max(0, Math.min(1, (j + jit()) / (S - 1))))));
    const vv = Math.max(fl, Math.min(1, lerp(val[0], val[1], Math.max(0, Math.min(1, (k + jit()) / (V - 1))))));
    const hex = rgbToHex(hsvToRgb({ h: (((spec.hue + dh) % 360) + 360) % 360, s: sv, v: vv }));
    cands.push({ hex, lab: rgbToOklab(hexToRgb(hex)!) });
  }
  const d = (a: [number, number, number], b: [number, number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // Start from the most saturated, brightest shade at the centre hue.
  const centre = rgbToOklab(hsvToRgb({ h: spec.hue, s: sat[1], v: val[1] }));
  const picked = [cands.reduce((best, c) => (d(c.lab, centre) < d(best.lab, centre) ? c : best))];
  const minD = cands.map((c) => d(c.lab, picked[0].lab));
  while (picked.length < n) {
    let bi = -1;
    for (let i = 0; i < cands.length; i++) if (bi < 0 || minD[i] > minD[bi]) bi = i;
    if (bi < 0 || minD[bi] < DISTINCT) break;
    picked.push(cands[bi]);
    for (let i = 0; i < cands.length; i++) minD[i] = Math.min(minD[i], d(cands[i].lab, cands[bi].lab));
  }
  return picked.map((c) => c.hex).sort((a, b) => hueOffset(a, spec.hue) - hueOffset(b, spec.hue));
}
const hueOffset = (hex: string, centre: number) => { const h = rgbToHsv(hexToRgb(hex)!).h; return ((h - centre + 540) % 360) - 180; };

// ---------------------------------------------------------------- layout over the keys

/** Keys that touch: same row with a small gap, or the next row overlapping in x. */
export const NEIGHBOURS: ReadonlyMap<number, readonly number[]> = (() => {
  const m = new Map<number, number[]>(KEYS.map((k) => [k.led, []]));
  const touch = (a: KeyDef, b: KeyDef) => {
    const sameRow = Math.abs(a.y - b.y) < 0.3;
    if (sameRow) return Math.min(Math.abs(a.x + a.w - b.x), Math.abs(b.x + b.w - a.x)) < 0.35;
    const vertical = Math.abs(a.y - b.y) < 1.6 && Math.abs(a.y - b.y) >= 0.3;
    const overlap = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    return vertical && overlap > 0.15;
  };
  for (const a of KEYS) for (const b of KEYS) if (a !== b && touch(a, b)) m.get(a.led)!.push(b.led);
  return m;
})();

const ZONE_OF = (() => {
  const order = ['fkeys', 'alpha', 'mods', 'arrows', 'nav'];
  const z = new Map<number, number>();
  order.forEach((id, i) => ZONES.find((x) => x.id === id)?.leds.forEach((l) => { if (!z.has(l)) z.set(l, i); }));
  for (const k of KEYS) if (!z.has(k.led)) z.set(k.led, k.row === 0 ? 0 : 2);
  return z;
})();
const ZONE_COUNT = 5;
const ROW_MAX = Math.max(...KEYS.map((k) => k.row));

/** Where a key sits along the layout's gradient, 0–1. Mixed has no gradient. */
function position(k: KeyDef, layout: ThemeLayout): number | null {
  if (layout === 'rows') return k.row / ROW_MAX;
  if (layout === 'columns') return (k.x + k.w / 2) / BOARD_W;
  if (layout === 'zones') return ZONE_OF.get(k.led)! / (ZONE_COUNT - 1);
  return null;
}

/**
 * Lays `shades` over every key that isn't in `keep`. Gradients pick from the few shades nearest the key's place along
 * the gradient; Mixed picks from all. Either way a key never gets the colour of a key it touches (kept keys count).
 * Returns LED index -> hex for the whole board (kept keys included, unchanged). `seed` changes with Shuffle.
 */
export function layOut(shades: readonly string[], layout: ThemeLayout, seed = 1, keep: Readonly<Record<string, string>> = {}): Record<string, string> {
  const out: Record<string, string> = { ...keep };
  if (!shades.length) return out;
  const r = rand(seed * 104729 + 7);
  // Sort shades dark to light so gradients run smoothly.
  const sorted = [...shades].sort((a, b) => rgbToOklab(hexToRgb(a)!)[0] - rgbToOklab(hexToRgb(b)!)[0]);
  const order = [...KEYS].sort((a, b) => a.row - b.row || a.x - b.x);
  for (const k of order) {
    if (keep[k.led] !== undefined) continue;
    const taken = new Set((NEIGHBOURS.get(k.led) ?? []).map((l) => out[l]).filter(Boolean).map((c) => c!.toLowerCase()));
    const pos = position(k, layout);
    let pick: string | undefined;
    for (let width = 1; width <= sorted.length && !pick; width++) {
      let pool: string[];
      if (pos === null) pool = sorted;
      else {
        const centre = pos * (sorted.length - 1);
        pool = sorted.filter((_, i) => Math.abs(i - centre) <= width);
      }
      const ok = pool.filter((c) => !taken.has(c.toLowerCase()));
      if (ok.length) pick = ok[Math.floor(r() * ok.length)];
      if (pos === null) break;
    }
    out[k.led] = pick ?? sorted[Math.floor(r() * sorted.length)];
  }
  return out;
}

/** Keys painted by hand: coloured now, and not the colour the last applied theme gave them. */
export function handPainted(current: Readonly<Record<string, string>>, lastTheme: Readonly<Record<string, string>> | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [led, c] of Object.entries(current)) {
    if (!c || c.toLowerCase() === '#000000') continue;
    if (!lastTheme || lastTheme[led]?.toLowerCase() !== c.toLowerCase()) out[led] = c;
  }
  return out;
}

/** Pairs of touching keys that share a colour (should be none). */
export function equalNeighbours(colors: Readonly<Record<string, string>>): [number, number][] {
  const bad: [number, number][] = [];
  for (const [a, ns] of NEIGHBOURS) for (const b of ns) if (a < b && colors[a] && colors[a]?.toLowerCase() === colors[b]?.toLowerCase()) bad.push([a, b]);
  return bad;
}

export const distinctCount = (shades: readonly string[]) =>
  shades.filter((c, i) => shades.slice(0, i).every((o) => dist(o, c) >= DISTINCT)).length;

// ---------------------------------------------------------------- saved themes (this browser)

const STORE = 'ea75.themes.v1';
export interface SavedThemes { custom: ThemeSpec[]; lastApplied: Record<string, string> | null }
export function loadThemes(): SavedThemes {
  try { return { custom: [], lastApplied: null, ...JSON.parse(localStorage.getItem(STORE) ?? '{}') }; } catch { return { custom: [], lastApplied: null }; }
}
export function saveThemes(t: SavedThemes) {
  try { localStorage.setItem(STORE, JSON.stringify(t)); } catch { /* storage full or blocked */ }
}

/** A custom theme centred on a colour the user picked. */
export function themeFromColor(hex: string, name: string, id: string): ThemeSpec {
  const c = rgbToHsv(hexToRgb(hex) ?? { r: 255, g: 0, b: 0 });
  const s0 = Math.max(0.1, c.s - 0.35), v0 = Math.max(0.45, c.v - 0.35);
  return { id, name, hue: c.h, spread: 24, sat: [s0, Math.min(1, Math.max(c.s, s0 + 0.3))], val: [v0, 1], custom: true };
}
