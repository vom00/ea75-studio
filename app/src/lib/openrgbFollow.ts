// The keyboard follows an OpenRGB device: the bridge reads that device's colours (a read only; OpenRGB and the device
// are not changed) and the Real-time page streams them to the keyboard on its existing 04 20 path. So when OpenRGB's
// Effects plugin cycles the mouse, dock and board, the EA75 cycles with them.
import { useSyncExternalStore } from 'react';
import { BOARD_W, KEYS } from '../protocol/layout.ts';
import type { RGB } from '../protocol/packets.ts';
import { bridgeUrl } from './openrgb.ts';
import { startTicker } from './ticker.ts';

export type FollowMapping = 'across' | 'one';

export interface FollowSettings {
  on: boolean;
  /** The followed device's key (name, location and serial, as the bridge gives it). */
  key: string | null;
  /** -1 for all of the device's LEDs, else one zone. */
  zone: number;
  mapping: FollowMapping;
}

interface Reading { key: string; name: string; colors: RGB[]; zones: { name: string; leds: number }[]; at: number }

interface State {
  settings: FollowSettings;
  reading: Reading | null;
  error: string | null;
  /** Reads a second over the last second, for the status line. */
  rate: number;
}

const STORE = 'ea75.openrgb.follow';
const DEFAULTS: FollowSettings = { on: false, key: null, zone: -1, mapping: 'across' };
const readSettings = (): FollowSettings => {
  try { return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<FollowSettings>) }; } catch { return DEFAULTS; }
};

let state: State = { settings: readSettings(), reading: null, error: null, rate: 0 };
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
/** Reads change many times a second, so a page picks only what it shows (the selector must return a stable value). */
export const useFollow = <T,>(select: (s: State) => T): T => useSyncExternalStore(subscribe, () => select(state));

export function setFollow(patch: Partial<FollowSettings>) {
  const settings = { ...state.settings, ...patch };
  if (patch.key !== undefined && patch.key !== state.settings.key) { settings.zone = -1; set({ reading: null, error: null }); }
  try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch { /* not remembered */ }
  set({ settings });
}

/**
 * Reads the followed device about `fps` times a second until the returned function is called. It skips a tick while
 * the last read is still on its way, and keeps the last colours if a read fails.
 */
export function startFollowing(fps: number): () => void {
  let busy = false;
  let stopped = false;
  const times: number[] = [];
  const tick = async () => {
    const key = state.settings.key;
    if (busy || stopped || !key) return;
    busy = true;
    try {
      const r = await fetch(`${bridgeUrl()}/api/openrgb/colors?key=${encodeURIComponent(key)}`, { cache: 'no-store' });
      const j = await r.json().catch(() => ({})) as { error?: string; name?: string; colors?: [number, number, number][]; zones?: Reading['zones']; at?: number };
      if (stopped || key !== state.settings.key) return;
      if (!r.ok || !j.colors) { set({ error: j.error ?? `The bridge answered ${r.status}.` }); return; }
      const now = performance.now();
      times.push(now);
      while (times.length && times[0] < now - 1000) times.shift();
      set({
        reading: { key, name: j.name ?? '', colors: j.colors.map(([r, g, b]) => ({ r, g, b })), zones: j.zones ?? [], at: j.at ?? Date.now() },
        error: null,
        rate: times.length,
      });
    } catch {
      if (!stopped) set({ error: 'The bridge is not running.' });
    } finally {
      busy = false;
    }
  };
  const stop = startTicker(1000 / Math.max(1, Math.min(30, fps)), () => void tick());
  void tick();
  return () => { stopped = true; stop(); set({ rate: 0 }); };
}

/** The LEDs of one zone (-1: all of them). OpenRGB lists a device's zones one after another in its LED list. */
export function zoneColors(colors: readonly RGB[], zones: readonly { leds: number }[], zone: number): RGB[] {
  if (zone < 0 || zone >= zones.length) return colors.slice();
  const start = zones.slice(0, zone).reduce((n, z) => n + z.leds, 0);
  return colors.slice(start, start + zones[zone].leds);
}

const CENTER_X = KEYS.map((k) => ({ led: k.led, x: (k.x + k.w / 2) / BOARD_W }));

/**
 * The device's colours on the keys. "across": the LEDs run left to right over the board, so each key takes the LED
 * under its column. "one": every key takes the average colour. `brightness` is 0-100.
 */
export function followMap(colors: readonly RGB[], mapping: FollowMapping, brightness = 100): Map<number, RGB> | null {
  const n = colors.length;
  if (!n) return null;
  const k = Math.max(0, Math.min(100, brightness)) / 100;
  const scale = (c: RGB): RGB => ({ r: Math.round(c.r * k), g: Math.round(c.g * k), b: Math.round(c.b * k) });
  const out = new Map<number, RGB>();
  if (mapping === 'one' || n === 1) {
    const sum = colors.reduce((t, c) => ({ r: t.r + c.r, g: t.g + c.g, b: t.b + c.b }), { r: 0, g: 0, b: 0 });
    const avg = scale({ r: sum.r / n, g: sum.g / n, b: sum.b / n });
    for (const key of CENTER_X) out.set(key.led, avg);
    return out;
  }
  for (const key of CENTER_X) out.set(key.led, scale(colors[Math.min(n - 1, Math.floor(key.x * n))]));
  return out;
}

/** What the keyboard shows while following, or null when there is nothing to show yet. */
export function followFrame(brightness: number): Map<number, RGB> | null {
  const { settings, reading } = state;
  if (!settings.on || !reading || reading.key !== settings.key) return null;
  return followMap(zoneColors(reading.colors, reading.zones, settings.zone), settings.mapping, brightness);
}
