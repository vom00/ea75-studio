// Talks to EA75 Studio's local bridge (bridge/server.ts), which relays a few OpenRGB SDK requests. The bridge does the
// checking (which packets may go out, the EA75 always left out, putting devices back); this file calls it, keeps the
// panel's state and works out which colours each device gets. Nothing here reaches the keyboard.
import { useSyncExternalStore } from 'react';
import { BOARD_W, KEYS } from '../protocol/layout.ts';
import type { LightingSettings, RGB } from '../protocol/packets.ts';
import { perKeyMap } from './actions.ts';
import { renderOnboard } from './effects.ts';
import { servedByBridge } from './appShell.ts';

export interface OrgbDevice {
  key: string;
  index: number;
  name: string;
  vendor: string;
  type: string;
  location: string;
  leds: number;
  zones: { name: string; leds: number }[];
  mode: string;
  excluded: string | null;
  changed: boolean;
  /** Something in OpenRGB (an effect or plugin) keeps changing its colours, so they would be painted over. */
  repainted: boolean;
}

export interface BridgeStatus {
  bridge: string;
  openrgb: { port: number; connected: boolean; protocol: number | null; serverProtocol: number | null; byteOrder: { raw: string; littleEndian: number } | null };
  changed: { key: string; name: string; since: number }[];
  error: string | null;
  events: { at: number; text: string }[];
  app: boolean;
}

/** idle: not looked for yet (nothing is fetched until the bridge has been used here, or the person asks). */
export type Phase = 'idle' | 'checking' | 'no-bridge' | 'ready' | 'connected';

interface State {
  phase: Phase;
  busy: string | null;
  status: BridgeStatus | null;
  devices: OrgbDevice[];
  selected: string[];
  error: string | null;
  note: string | null;
}

const SELECTED = 'ea75.openrgb.selected';
const ASKED = 'ea75.openrgb.ok';
const USED = 'ea75.openrgb.used';
const readSelected = (): string[] => { try { return JSON.parse(localStorage.getItem(SELECTED) ?? '[]') as string[]; } catch { return []; } };

let state: State = { phase: 'idle', busy: null, status: null, devices: [], selected: readSelected(), error: null, note: null };
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };

export const useOpenRGB = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state);

/** Where the bridge is: the same address when it serves this page, else its default address on this computer. */
export function bridgeUrl(): string {
  try { const o = localStorage.getItem('ea75.bridge'); if (o) return o.replace(/\/$/, ''); } catch { /* no storage */ }
  return servedByBridge() ? '' : 'http://127.0.0.1:5176';
}

class BridgeDown extends Error {}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(bridgeUrl() + path, {
      method,
      cache: 'no-store',
      headers: method === 'POST' ? { 'content-type': 'application/json' } : undefined,
      body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
    });
  } catch {
    throw new BridgeDown('The bridge is not running.');
  }
  const j = await r.json().catch(() => ({})) as { error?: string };
  if (!r.ok) throw new Error(j.error ?? `The bridge answered ${r.status}.`);
  return j as T;
}

async function run(label: string, fn: () => Promise<void>) {
  if (state.busy) return;
  set({ busy: label, error: null, note: null });
  try {
    await fn();
  } catch (e) {
    if (e instanceof BridgeDown) set({ phase: 'no-bridge', status: null, devices: [] });
    else set({ error: (e as Error).message });
  } finally {
    set({ busy: null });
  }
}

const apply = (status: BridgeStatus, devices?: OrgbDevice[]) => set({
  status,
  phase: status.openrgb.connected ? 'connected' : 'ready',
  ...(devices ? { devices } : {}),
  ...(status.openrgb.connected ? {} : { devices: [] }),
});

/** Looks for the bridge without being asked only when it served this page or has been found here before, so a
 *  Settings visit on a computer without it does not try (and log) a failed connection. */
export function checkIfUsed() {
  let used = false;
  try { used = localStorage.getItem(USED) === '1'; } catch { /* not remembered */ }
  if (used || servedByBridge()) void check();
}

export const check = () => run('Checking', async () => {
  set({ phase: state.phase === 'connected' ? 'connected' : 'checking' });
  const status = await call<BridgeStatus>('GET', '/api/status');
  try { localStorage.setItem(USED, '1'); } catch { /* looked for again only on request */ }
  const devices = status.openrgb.connected ? (await call<{ devices: OrgbDevice[] }>('GET', '/api/openrgb/devices')).devices : [];
  apply(status, devices);
});

export const connect = () => run('Connecting', async () => {
  try {
    const r = await call<{ status: BridgeStatus; devices: OrgbDevice[] }>('POST', '/api/openrgb/connect');
    apply(r.status, r.devices);
  } catch (e) {
    if (!(e instanceof BridgeDown)) set({ status: await call<BridgeStatus>('GET', '/api/status').catch(() => state.status) });
    throw e;
  }
});

export const disconnect = () => run('Disconnecting', async () => {
  apply((await call<{ status: BridgeStatus }>('POST', '/api/openrgb/disconnect')).status);
});

export const refresh = () => run('Refreshing', async () => {
  const { devices } = await call<{ devices: OrgbDevice[] }>('GET', '/api/openrgb/devices?refresh=1');
  apply(await call<BridgeStatus>('GET', '/api/status'), devices);
});

export function toggleSelected(key: string, on: boolean) {
  const selected = on ? [...new Set([...state.selected, key])] : state.selected.filter((k) => k !== key);
  try { localStorage.setItem(SELECTED, JSON.stringify(selected)); } catch { /* not remembered */ }
  set({ selected });
}

/** The one-time ask before the first colours go to a device through OpenRGB, remembered in this browser. */
function okToShow(names: string[]): boolean {
  try { if (localStorage.getItem(ASKED) === '1') return true; } catch { /* ask */ }
  const yes = window.confirm(
    `First time showing colours through OpenRGB, on: ${names.join(', ')}.\n\n` +
    'OpenRGB switches each of these to its direct mode for now. Nothing is saved to the devices. ' +
    '"Give back" (or stopping the bridge) puts their own lighting back. This is asked once.\n\nShow now?',
  );
  if (yes) { try { localStorage.setItem(ASKED, '1'); } catch { /* asked again next time */ } }
  return yes;
}

export const show = (plan: { device: OrgbDevice; colors: RGB[] }[]) => {
  if (!plan.length || !okToShow(plan.map((p) => p.device.name))) return Promise.resolve();
  return run('Showing', async () => {
    const r = await call<{ results: { key: string; ok: boolean; error?: string }[]; status: BridgeStatus }>('POST', '/api/openrgb/show', {
      items: plan.map((p) => ({ key: p.device.key, colors: p.colors.map((c) => [c.r, c.g, c.b]) })),
    });
    const failed = r.results.filter((x) => !x.ok);
    const { devices } = await call<{ devices: OrgbDevice[] }>('GET', '/api/openrgb/devices');
    apply(r.status, devices);
    const ok = r.results.length - failed.length;
    set({
      note: ok ? `Sent to ${ok} device${ok === 1 ? '' : 's'}.` : null,
      error: failed.length ? failed.map((x) => x.error).join(' ') : null,
    });
  });
};

export const giveBack = () => run('Giving back', async () => {
  const r = await call<{ results: { name: string; ok: boolean; verified?: boolean; error?: string }[]; status: BridgeStatus }>('POST', '/api/openrgb/give-back');
  const { devices } = await call<{ devices: OrgbDevice[] }>('GET', '/api/openrgb/devices');
  apply(r.status, devices);
  const back = r.results.filter((x) => x.ok);
  const differ = back.filter((x) => !x.verified).map((x) => x.name);
  set({
    note: back.length ? `Gave back ${back.length} device${back.length === 1 ? '' : 's'}${differ.length ? '' : '; OpenRGB reads the same mode and colours as before'}.` : 'Nothing to give back.',
    error: [...r.results.filter((x) => !x.ok).map((x) => `${x.name}: ${x.error}`), ...(differ.length ? [`OpenRGB reads something different back for ${differ.join(', ')}.`] : [])].join(' ') || null,
  });
});

// ---- Colours ----

const CENTER_X = new Map(KEYS.map((k) => [k.led, k.x + k.w / 2]));

/** What the keyboard is set to show, at full brightness. An animated effect gives the frame at `tMs`. */
export function keyboardColors(active: 'lighting' | 'perKey', lighting: LightingSettings, perKey: Record<string, string>, tMs: number): Map<number, RGB> {
  return active === 'perKey' ? perKeyMap(perKey) : renderOnboard({ ...lighting, brightness: 5 }, tMs);
}

const isLit = (c: RGB | undefined): c is RGB => !!c && (c.r > 0 || c.g > 0 || c.b > 0);

/**
 * The keyboard's colours from left to right over n LEDs. Each LED looks at the middle of its slice of the board and
 * takes the average of the lit keys in that column (so a few LEDs keep clear colours instead of a blend of the whole
 * slice), or the nearest lit key when that column is dark.
 */
export function spread(keyColors: ReadonlyMap<number, RGB>, n: number): RGB[] {
  const keys = KEYS.map((k) => ({ x: CENTER_X.get(k.led)!, c: keyColors.get(k.led) }));
  const lit = keys.filter((k): k is { x: number; c: RGB } => isLit(k.c));
  return Array.from({ length: n }, (_, j) => {
    if (!lit.length) return { r: 0, g: 0, b: 0 };
    const mid = ((j + 0.5) / n) * BOARD_W;
    const col = lit.filter((k) => Math.abs(k.x - mid) <= 0.5);
    if (!col.length) {
      const near = lit.reduce((best, k) => (Math.abs(k.x - mid) < Math.abs(best.x - mid) ? k : best));
      return { ...near.c };
    }
    const sum = col.reduce((t, k) => ({ r: t.r + k.c.r, g: t.g + k.c.g, b: t.b + k.c.b }), { r: 0, g: 0, b: 0 });
    return { r: Math.round(sum.r / col.length), g: Math.round(sum.g / col.length), b: Math.round(sum.b / col.length) };
  });
}
