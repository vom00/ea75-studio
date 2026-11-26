// Effect catalog and renderers.
//  - Onboard effects (op 0x13): the keyboard animates them itself; renderOnboard() is an on-screen approximation for
//    preview only. Names and control flags are from the official app's database; the exact firmware animation is not
//    documented, so previews are labelled as approximate in the UI.
//  - Live effects: computed here and streamed to the keyboard with 04 20 frames (Real-time lighting, Music).
import { KEYS } from '../protocol/layout.ts';
import type { LightingSettings, RGB } from '../protocol/packets.ts';
import { BLACK, hexToRgb, hueColor, mix, sampleGradient, scale } from './color.ts';
import type { LiveLayer } from './store.ts';

export const Cap = { Bright: 0x01, Speed: 0x02, Dir2: 0x04, Dir4: 0x08, Color: 0x10, Rainbow: 0x20 } as const;

export const ONBOARD: readonly { mode: number; name: string; caps: number; reactive?: boolean }[] = [
  { mode: 1, name: 'Static', caps: 0x31 },
  { mode: 2, name: 'Single On', caps: 0x33, reactive: true },
  { mode: 3, name: 'Single Off', caps: 0x33, reactive: true },
  { mode: 4, name: 'Glittering', caps: 0x33 },
  { mode: 5, name: 'Fluttering', caps: 0x33 },
  { mode: 6, name: 'Colourful', caps: 0x03 },
  { mode: 7, name: 'Breath', caps: 0x33 },
  { mode: 8, name: 'Spectrum', caps: 0x03 },
  { mode: 9, name: 'Outward', caps: 0x33 },
  { mode: 10, name: 'Scrolling', caps: 0x3b },
  { mode: 11, name: 'Rolling', caps: 0x37 },
  { mode: 12, name: 'Rotating', caps: 0x37 },
  { mode: 13, name: 'Explode', caps: 0x33, reactive: true },
  { mode: 14, name: 'Launch', caps: 0x33, reactive: true },
  { mode: 15, name: 'Ripples', caps: 0x33, reactive: true },
  { mode: 16, name: 'Flowing', caps: 0x37 },
  { mode: 17, name: 'Pulsating', caps: 0x33 },
  { mode: 18, name: 'Tilt', caps: 0x37 },
  { mode: 19, name: 'Shuttle', caps: 0x33 },
  { mode: 0, name: 'Off', caps: 0 },
];

// CAPTURE: the maker's app sends ► 0 and ◄ 1 for the 2-way effects, and ▲ 2 and ▼ 3 for Scrolling, which it offers
// only up and down (on the keyboard, 0 scrolls like 3).
export const DIRECTIONS = [
  { value: 0, label: 'Right', arrow: '→' },
  { value: 1, label: 'Left', arrow: '←' },
  { value: 2, label: 'Up', arrow: '↑' },
  { value: 3, label: 'Down', arrow: '↓' },
] as const;
export const directionsFor = (caps: number) => (caps & Cap.Dir4 ? DIRECTIONS.slice(2) : caps & Cap.Dir2 ? DIRECTIONS.slice(0, 2) : []);
/** The direction an effect starts with when picked: Scrolling has no 0 arrow, so it starts on ▼. */
export const defaultDirection = (caps: number) => (caps & Cap.Dir4 ? 3 : 0);

// Key centers in units.
const CENTERS = new Map(KEYS.map((k) => [k.led, { x: k.x + k.w / 2, y: k.y + k.h / 2 }]));
const W = Math.max(...KEYS.map((k) => k.x + k.w));
const H = Math.max(...KEYS.map((k) => k.y + k.h));
const CX = W / 2, CY = H / 2;

// Deterministic per-key noise.
const seed = new Map(KEYS.map((k, i) => [k.led, ((i * 2654435761) >>> 0) / 2 ** 32]));
const frac = (v: number) => v - Math.floor(v);

/** Recent key presses (LED -> time in ms), for reactive previews. */
export const hits = new Map<number, number>();

const speedK = (s: number) => 0.35 + s * 0.42;

/** The effect's color for a key: its single color, or a hue spread across the board when rainbow is on. */
function baseColor(s: LightingSettings, led: number, t: number): RGB {
  if (s.rainbow) return hueColor((CENTERS.get(led)!.x / W) * 360 + t * 30);
  return s.color;
}

export function renderOnboard(s: LightingSettings, tMs: number): Map<number, RGB> {
  const out = new Map<number, RGB>();
  const t = (tMs / 1000) * speedK(s.speed);
  const bright = s.brightness / 5;
  const dir = s.direction;
  for (const k of KEYS) {
    const led = k.led;
    const { x, y } = CENTERS.get(led)!;
    const r = seed.get(led)!;
    let c: RGB = BLACK;
    switch (s.mode) {
      case 0: c = BLACK; break;
      case 1: c = baseColor(s, led, t); break;
      case 2: { // light on press, fade
        const h = hits.get(led);
        const age = h === undefined ? Infinity : (tMs - h) / 1000;
        c = scale(baseColor(s, led, t), Math.max(0, 1 - age * speedK(s.speed) * 0.8));
        break;
      }
      case 3: { // lit, press turns the key off then it returns
        const h = hits.get(led);
        const age = h === undefined ? Infinity : (tMs - h) / 1000;
        c = scale(s.rainbow ? hueColor(r * 360) : s.color, Math.min(1, age * speedK(s.speed) * 0.8));
        break;
      }
      case 4: { // glittering: random sparkle
        const p = frac(t * 0.9 + r * 7.3);
        c = scale(s.rainbow ? hueColor(frac(r * 3 + Math.floor(t * 0.9 + r * 7.3) * 0.37) * 360) : s.color, p < 0.18 ? 1 - p / 0.18 : 0);
        break;
      }
      case 5: { // fluttering: slow random fades
        const p = (Math.sin((t * 1.4 + r * 40) * 1.3) + 1) / 2;
        c = scale(s.rainbow ? hueColor(r * 360 + t * 20) : s.color, p * p);
        break;
      }
      case 6: c = hueColor(r * 360 + t * 60); break;
      case 7: c = scale(baseColor(s, led, t), (Math.sin(t * 2.2) + 1) / 2); break;
      case 8: c = hueColor(t * 50); break;
      case 9: { // outward rings
        const d = Math.hypot(x - CX, (y - CY) * 1.4);
        c = s.rainbow ? hueColor(d * 30 - t * 160) : scale(s.color, (Math.sin(d * 1.1 - t * 5) + 1) / 2);
        break;
      }
      case 10: case 11: case 16: case 18: { // directional waves
        const vertical = s.mode === 10 || dir === 2 || dir === 3; // Scrolling only runs up or down
        const along = vertical ? y / H : x / W;
        const sign = dir === 1 || dir === 2 ? 1 : -1; // +1 moves the pattern left / up
        const tilt = s.mode === 18 ? (y / H) * 0.5 : s.mode === 16 ? (y / H) * 0.25 : 0;
        const phase = along + tilt + sign * t * 0.35;
        c = s.rainbow ? hueColor(phase * 360) : scale(s.color, (Math.sin(phase * Math.PI * 4) + 1) / 2);
        break;
      }
      case 12: { // rotating
        const a = Math.atan2(y - CY, x - CX) / (Math.PI * 2);
        const phase = a + (dir === 1 ? -1 : 1) * t * 0.3;
        c = s.rainbow ? hueColor(phase * 360) : scale(s.color, (Math.sin(phase * Math.PI * 2) + 1) / 2);
        break;
      }
      case 13: case 15: { // explode / ripples from presses
        let v = 0;
        for (const [hl, ht] of hits) {
          const hc = CENTERS.get(hl);
          if (!hc) continue;
          const age = (tMs - ht) / 1000;
          if (age > 2.5) continue;
          const d = Math.hypot(x - hc.x, y - hc.y);
          const front = age * 6 * speedK(s.speed);
          const ring = s.mode === 15 ? Math.max(0, 1 - Math.abs(d - front) * 1.4) : d < front ? Math.max(0, 1 - front / 9) : 0;
          v = Math.max(v, ring * Math.max(0, 1 - age / 2.5));
        }
        c = scale(s.rainbow ? hueColor(r * 360 + t * 40) : s.color, v);
        break;
      }
      case 14: { // launch: column rises from pressed key
        let v = 0;
        for (const [hl, ht] of hits) {
          const hc = CENTERS.get(hl);
          if (!hc) continue;
          const age = (tMs - ht) / 1000;
          if (age > 1.6 || Math.abs(x - hc.x) > 0.6) continue;
          const head = hc.y - age * 7 * speedK(s.speed);
          if (y <= hc.y && y >= head - 0.5) v = Math.max(v, 1 - Math.abs(y - head) / 3);
        }
        c = scale(s.rainbow ? hueColor(x * 22) : s.color, v);
        break;
      }
      case 17: c = scale(baseColor(s, led, t), (Math.sin(t * 3 + (k.row % 2) * Math.PI) + 1) / 2); break;
      case 19: { // shuttle
        const pos = (Math.sin(t * 1.6) * 0.5 + 0.5) * W;
        c = scale(s.rainbow ? hueColor((pos / W) * 360) : s.color, Math.max(0, 1 - Math.abs(x - pos) / 1.6));
        break;
      }
      case 0x80: c = BLACK; break;
    }
    out.set(led, scale(c, bright));
  }
  return out;
}

// ------------------------------------------------------------------ live (software) effects

export const LIVE_EFFECTS: readonly { id: LiveLayer['effect']; name: string; colors: number }[] = [
  { id: 'static', name: 'Static on', colors: 1 },
  { id: 'starlight', name: 'Starlight', colors: 3 },
  { id: 'flutter', name: 'Fluttering', colors: 2 },
  { id: 'breathing', name: 'Dynamic breathing', colors: 3 },
  { id: 'fountain', name: 'Colorful fountain', colors: 0 },
  { id: 'rainbowWave', name: 'Rainbow wave', colors: 0 },
  { id: 'currents', name: 'Following currents', colors: 3 },
  { id: 'peak', name: 'Peak revolving', colors: 2 },
  { id: 'off', name: 'Turn off', colors: 0 },
];

const pal = (layer: LiveLayer, i: number): RGB => hexToRgb(layer.colors[i % Math.max(1, layer.colors.length)] ?? '#ffffff') ?? BLACK;

export function renderLive(layers: readonly LiveLayer[], tMs: number, brightness = 100): Map<number, RGB> {
  const out = new Map<number, RGB>();
  for (const layer of layers) {
    const t = (tMs / 1000) * (0.3 + layer.speed * 0.35);
    for (const led of layer.leds) {
      const p = CENTERS.get(led);
      if (!p) continue;
      const r = seed.get(led)!;
      let c: RGB = BLACK;
      switch (layer.effect) {
        case 'static': c = pal(layer, 0); break;
        case 'starlight': {
          const ph = frac(t * 0.6 + r * 9.1);
          c = scale(pal(layer, Math.floor(r * 97 + t * 0.6)), ph < 0.25 ? Math.sin((ph / 0.25) * Math.PI) : 0);
          break;
        }
        case 'flutter': c = mix(pal(layer, 0), pal(layer, 1), (Math.sin(t * 2 + r * 30) + 1) / 2); break;
        case 'breathing': {
          const cyc = Math.floor(t / Math.PI);
          c = scale(pal(layer, cyc), Math.sin(frac(t / Math.PI) * Math.PI));
          break;
        }
        case 'fountain': {
          const d = Math.hypot(p.x - CX, (p.y - H) * 1.6);
          c = hueColor(d * 28 - t * 140);
          break;
        }
        case 'rainbowWave': c = hueColor((p.x / W) * 360 - t * 120); break;
        case 'currents': {
          const stops = layer.colors.map((color, i) => ({ at: i / Math.max(1, layer.colors.length - 1), color }));
          c = sampleGradient(stops.length ? stops : [{ at: 0, color: '#ffffff' }], frac(p.x / W - t * 0.25 + p.y / H * 0.15));
          break;
        }
        case 'peak': {
          const a = frac(Math.atan2(p.y - CY, p.x - CX) / (Math.PI * 2) - t * 0.3);
          c = mix(pal(layer, 1), pal(layer, 0), Math.max(0, 1 - a * 4));
          break;
        }
        case 'off': c = BLACK; break;
      }
      out.set(led, c);
    }
  }
  if (brightness !== 100) for (const [k, v] of out) out.set(k, scale(v, brightness / 100));
  return out;
}

// ------------------------------------------------------------------ physical key -> LED, for reactive previews

const CODE_TO_HID: Record<string, number> = {
  Escape: 0x29, Backquote: 0x35, Minus: 0x2d, Equal: 0x2e, Backspace: 0x2a, Tab: 0x2b, BracketLeft: 0x2f,
  BracketRight: 0x30, Backslash: 0x31, CapsLock: 0x39, Semicolon: 0x33, Quote: 0x34, Enter: 0x28, ShiftLeft: 0xe1,
  ShiftRight: 0xe5, Comma: 0x36, Period: 0x37, Slash: 0x38, ControlLeft: 0xe0, ControlRight: 0xe4, MetaLeft: 0xe3,
  AltLeft: 0xe2, AltRight: 0xe6, Space: 0x2c, ArrowUp: 0x52, ArrowDown: 0x51, ArrowLeft: 0x50, ArrowRight: 0x4f,
  Delete: 0x4c, Home: 0x4a, End: 0x4d,
};
for (let i = 0; i < 26; i++) CODE_TO_HID[`Key${String.fromCharCode(65 + i)}`] = 0x04 + i;
for (let i = 1; i <= 9; i++) CODE_TO_HID[`Digit${i}`] = 0x1d + i;
CODE_TO_HID.Digit0 = 0x27;
for (let i = 1; i <= 12; i++) CODE_TO_HID[`F${i}`] = 0x39 + i;

export function ledForCode(code: string): number | undefined {
  const hid = CODE_TO_HID[code];
  return hid === undefined ? undefined : KEYS.find((k) => k.hid === hid)?.led;
}
export function hidForCode(code: string): number | undefined {
  return CODE_TO_HID[code];
}
