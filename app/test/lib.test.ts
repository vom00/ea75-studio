import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hexToRgb, hsvToRgb, rgbToHex, rgbToHsv, sampleGradient } from '../src/lib/color.ts';
import { LCD, buildBlob, packRgb565, quantize565 } from '../src/lib/lcdBlob.ts';
import { lcdUploadTx } from '../src/protocol/packets.ts';
import { DELAYS, testRgba } from '../cli/screen-test-frames.ts';
import { textToSteps } from '../src/lib/macroText.ts';
import { ONBOARD, renderLive, renderOnboard } from '../src/lib/effects.ts';
import { ZONES } from '../src/lib/zones.ts';
import { KEYS } from '../src/protocol/layout.ts';

describe('color', () => {
  it('round-trips hex and HSV', () => {
    for (const h of ['#000000', '#ffffff', '#ff8000', '#123456', '#00b4ff']) {
      expect(rgbToHex(hexToRgb(h)!)).toBe(h);
      expect(rgbToHex(hsvToRgb(rgbToHsv(hexToRgb(h)!)))).toBe(h);
    }
    expect(hexToRgb('#abc')).toEqual({ r: 0xaa, g: 0xbb, b: 0xcc });
    expect(hexToRgb('nope')).toBeNull();
  });
  it('gradient hits its stops exactly', () => {
    const stops = [{ at: 0, color: '#ff0000' }, { at: 1, color: '#0000ff' }];
    expect(rgbToHex(sampleGradient(stops, 0))).toBe('#ff0000');
    expect(rgbToHex(sampleGradient(stops, 1))).toBe('#0000ff');
    const mid = sampleGradient(stops, 0.5);
    expect(mid.r).toBeGreaterThan(0);
    expect(mid.b).toBeGreaterThan(0);
  });
});

describe('layout', () => {
  it('has 80 keys with key index == LED index, 1..120', () => {
    expect(KEYS).toHaveLength(80);
    expect(KEYS.every((k) => k.index === k.led && k.led >= 1 && k.led <= 120)).toBe(true);
    expect(new Set(KEYS.map((k) => k.led)).size).toBe(80);
  });
  it('zones only reference real keys', () => {
    const leds = new Set(KEYS.map((k) => k.led));
    for (const z of ZONES) { expect(z.leds.length).toBeGreaterThan(0); expect(z.leds.every((l) => leds.has(l))).toBe(true); }
  });
});

describe('effects', () => {
  it('renders every onboard effect for every key', () => {
    for (const e of ONBOARD) {
      const m = renderOnboard({ mode: e.mode, color: { r: 255, g: 0, b: 0 }, rainbow: false, brightness: 5, speed: 3, direction: 0 }, 1234);
      expect(m.size).toBe(80);
    }
  });
  it('off mode is dark', () => {
    const m = renderOnboard({ mode: 0, color: { r: 255, g: 255, b: 255 }, rainbow: true, brightness: 5, speed: 3, direction: 0 }, 0);
    expect([...m.values()].every((c) => c.r === 0 && c.g === 0 && c.b === 0)).toBe(true);
  });
  it('live layers draw in order, later on top', () => {
    const m = renderLive([
      { id: 'a', name: 'a', leds: [1, 2], effect: 'static', colors: ['#ff0000'], speed: 1 },
      { id: 'b', name: 'b', leds: [2], effect: 'static', colors: ['#0000ff'], speed: 1 },
    ], 0);
    expect(m.get(1)).toEqual({ r: 255, g: 0, b: 0 });
    expect(m.get(2)).toEqual({ r: 0, g: 0, b: 255 });
  });
});

describe('screen encoding', () => {
  const frame = (r: number, g: number, b: number, delay = 100) => {
    const rgba = new Uint8ClampedArray(LCD.W * LCD.H * 4);
    for (let i = 0; i < rgba.length; i += 4) { rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = 255; }
    return { rgba, delay };
  };
  it('packs RGB565 little-endian', () => {
    expect(Array.from(packRgb565(new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255])))).toEqual([0x00, 0xf8, 0xe0, 0x07, 0x1f, 0x00]);
  });
  it('quantizes to 565 levels', () => {
    // 100 -> red/blue level 12 of 31 (shows as 99), green level 25 of 63 (shows as 101)
    const q = quantize565(new Uint8ClampedArray([100, 100, 100, 255]), false, 1, 1);
    expect(Array.from(q)).toEqual([99, 101, 99, 255]);
  });
  it('builds the blob: count, delays in 2 ms units, frames at 256, FF padding to 4 KiB', () => {
    const blob = buildBlob([frame(255, 0, 0, 100), frame(0, 0, 255, 500)], false);
    expect(blob.length % 4096).toBe(0);
    expect(blob[0]).toBe(2);
    expect([blob[1], blob[2]]).toEqual([50, 250]);
    expect(blob.subarray(3, 256).every((v) => v === 0xff)).toBe(true); // CAPTURE: the official header is FF-filled
    expect([blob[256], blob[257]]).toEqual([0x00, 0xf8]);
    const second = 256 + LCD.W * LCD.H * 2;
    expect([blob[second], blob[second + 1]]).toEqual([0x1f, 0x00]);
    const end = 256 + 2 * LCD.W * LCD.H * 2;
    expect(blob[end]).toBe(0xff);
    expect(blob[blob.length - 1]).toBe(0xff);
  });
  it('equals the official app\'s upload of the same two frames, byte for byte (CAPTURE)', () => {
    // fixtures/screen-upload.bin: the 32 pages the official app wrote for analysis/captures/screen-test.gif
    // (cli/screen-capture.ts). Pure colors, so dithering cannot change them.
    const captured = new Uint8Array(readFileSync(new URL('./fixtures/screen-upload.bin', import.meta.url)));
    const ours = buildBlob([0, 1].map((f) => ({ rgba: testRgba(f as 0 | 1), delay: DELAYS[f] })), true);
    expect(ours.length).toBe(captured.length);
    expect(Buffer.from(ours).equals(Buffer.from(captured))).toBe(true);
    expect(lcdUploadTx(ours).steps.filter((s) => s.kind === 'page').length).toBe(32); // the official 04 72 .. 20
  });
  it('rejects too many frames', () => {
    const f = frame(0, 0, 0);
    expect(() => buildBlob(Array.from({ length: LCD.MAX_FRAMES + 1 }, () => f), false)).toThrow();
    expect(() => buildBlob([], false)).toThrow();
  });
});

describe('text to macro', () => {
  it('types letters, shifted symbols and skips the rest', () => {
    const s = textToSteps('aB!é', 20);
    expect(s.map((x) => `${x.event}:${x.code.toString(16)}`)).toEqual([
      'keyDown:4', 'keyUp:4',
      'keyDown:e1', 'keyDown:5', 'keyUp:5', 'keyUp:e1',
      'keyDown:e1', 'keyDown:1e', 'keyUp:1e', 'keyUp:e1',
    ]);
  });
});

// ---- OpenRGB colour spread (Phase 5b) ----
import { spread } from '../src/lib/openrgb.ts';
import { KEYS as ALL_KEYS } from '../src/protocol/layout.ts';

describe('spread keyboard colours over another device', () => {
  const byX = (fn: (x: number) => { r: number; g: number; b: number }) => new Map(ALL_KEYS.map((k) => [k.led, fn(k.x + k.w / 2)]));
  it('keeps left on the left and right on the right', () => {
    const m = byX((x) => (x < 8 ? { r: 255, g: 0, b: 0 } : { r: 0, g: 0, b: 255 }));
    const s = spread(m, 4);
    expect(s[0]).toEqual({ r: 255, g: 0, b: 0 });
    expect(s[3]).toEqual({ r: 0, g: 0, b: 255 });
  });
  it('gives every LED a colour, even with more LEDs than key columns', () => {
    const m = byX(() => ({ r: 10, g: 20, b: 30 }));
    const s = spread(m, 120);
    expect(s).toHaveLength(120);
    expect(s.every((c) => c.r === 10 && c.g === 20 && c.b === 30)).toBe(true);
  });
  it('ignores unlit keys, and an unlit keyboard gives black', () => {
    const one = new Map([[ALL_KEYS[0].led, { r: 0, g: 200, b: 0 }]]);
    expect(spread(one, 3).every((c) => c.g === 200)).toBe(true);
    expect(spread(new Map(), 2)).toEqual([{ r: 0, g: 0, b: 0 }, { r: 0, g: 0, b: 0 }]);
  });
});

// ---- The keyboard follows an OpenRGB device (Phase 5c) ----
import { followMap, zoneColors } from '../src/lib/openrgbFollow.ts';

describe('keyboard follows an OpenRGB device', () => {
  const red = { r: 255, g: 0, b: 0 };
  const blue = { r: 0, g: 0, b: 255 };
  const leftmost = [...ALL_KEYS].sort((a, b) => a.x - b.x)[0];
  const rightmost = [...ALL_KEYS].sort((a, b) => b.x + b.w - (a.x + a.w))[0];
  it('one LED colours every key', () => {
    const m = followMap([red], 'across')!;
    expect(m.size).toBe(ALL_KEYS.length);
    expect([...m.values()].every((c) => c.r === 255 && c.g === 0 && c.b === 0)).toBe(true);
  });
  it('across: the first LEDs land on the left keys, the last on the right', () => {
    const m = followMap([red, red, blue, blue], 'across')!;
    expect(m.get(leftmost.led)).toEqual(red);
    expect(m.get(rightmost.led)).toEqual(blue);
  });
  it('one colour: every key takes the average, and brightness scales it', () => {
    const m = followMap([red, blue], 'one', 50)!;
    expect(new Set([...m.values()].map((c) => `${c.r},${c.g},${c.b}`))).toEqual(new Set(['64,0,64']));
  });
  it('nothing to follow gives nothing, not black', () => {
    expect(followMap([], 'across')).toBeNull();
  });
  it('picks one zone out of the device LED list', () => {
    const colors = [red, blue, blue, red, red, red];
    const zones = [{ leds: 1 }, { leds: 2 }, { leds: 3 }];
    expect(zoneColors(colors, zones, 1)).toEqual([blue, blue]);
    expect(zoneColors(colors, zones, 2)).toEqual([red, red, red]);
    expect(zoneColors(colors, zones, -1)).toHaveLength(6);
  });
});
