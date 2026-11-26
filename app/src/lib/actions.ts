// High-level keyboard operations used by the pages: build the transaction(s), send, and record what was applied.
import { clockTx, keyLayerTx, lcdUploadTx, lightingTx, macrosTx, optionsTx, parseTable, perKeyTx, readPerKeyTx } from '../protocol/packets.ts';
import type { LightingSettings, RGB } from '../protocol/packets.ts';
import type { KeyAction } from '../protocol/keycodes.ts';
import { TABLE_BYTES } from '../protocol/constants.ts';
import { KEYS } from '../protocol/layout.ts';
import { hexToRgb, rgbToHex } from './color.ts';
import { device } from './device.ts';
import { getState, markApplied } from './store.ts';
import type { Doc } from './store.ts';

export const perKeyMap =(colors: Record<string, string>): Map<number, RGB> => {
  const m = new Map<number, RGB>();
  for (const k of KEYS) {
    const c = colors[k.led];
    m.set(k.led, (c && hexToRgb(c)) || { r: 0, g: 0, b: 0 });
  }
  return m;
};

export const layerMap = (layer: Record<string, KeyAction>): Map<number, KeyAction> =>
  new Map(Object.entries(layer).map(([k, v]) => [Number(k), v]));

export async function applyLighting(s: LightingSettings = getState().doc.lighting, quiet = false) {
  const r = await device.send('Lighting', [lightingTx(s)], { quiet });
  if (r) markApplied('lighting', s);
  return !!r;
}

export async function applyPerKey(p: Doc['perKey'] = getState().doc.perKey) {
  device.stopStream();
  const r = await device.send('Per-key colors', perKeyTx(perKeyMap(p.colors), p.brightness));
  if (r) markApplied('perKey', p);
  return !!r;
}

/** After a live preview: hand the keyboard back to whatever it was last told to run. */
export async function restoreActive() {
  device.stopStream();
  const { lib, doc } = getState();
  if (lib.active === 'perKey' && lib.applied.perKey) {
    const p = JSON.parse(lib.applied.perKey) as Doc['perKey'];
    return !!(await device.send('Restore per-key colors', perKeyTx(perKeyMap(p.colors), p.brightness), { quiet: true }));
  }
  const s = lib.applied.lighting ? (JSON.parse(lib.applied.lighting) as LightingSettings) : doc.lighting;
  return !!(await device.send('Restore lighting', [lightingTx(s)], { quiet: true }));
}

/** Reads the colors the keyboard is showing right now (04 F5). For per-key mode that is the stored scheme. */
export async function readColors(): Promise<Record<string, string> | null> {
  // Before the 04 F5 count fix the keyboard sometimes refused a read (seen on the device); one retry stays as a guard.
  let t: Uint8Array | undefined;
  for (let attempt = 0; attempt < 2 && (!t || t.length < TABLE_BYTES); attempt++) {
    const r = await device.send('Read colors', [readPerKeyTx()], { quiet: attempt === 0 });
    if (!r) return null;
    t = r[0]?.table;
  }
  if (!t || t.length < TABLE_BYTES) { device.log('warn', 'The keyboard did not send its whole color table. Try again in a few seconds.'); return null; }
  const out: Record<string, string> = {};
  const m = parseTable(t);
  for (const k of KEYS) { const c = m.get(k.led); if (c) out[k.led] = rgbToHex(c); }
  return out;
}

export async function applyLayer(layer: 'top' | 'fn') {
  const actions = getState().doc.keymap[layer];
  const r = await device.send(layer === 'top' ? 'Key layer (top)' : 'Key layer (Fn)', [keyLayerTx(layer, layerMap(actions))]);
  if (r) markApplied(layer === 'top' ? 'keymapTop' : 'keymapFn', actions);
  return !!r;
}

export async function applyMacros() {
  const macros = getState().doc.macros;
  let tx;
  try { tx = macrosTx(macros); } catch (e) { device.log('error', (e as Error).message); return false; }
  const r = await device.send('Macros', [tx]);
  if (r) markApplied('macros', macros);
  return !!r;
}

export async function applyOptions() {
  const o = getState().doc.options;
  const r = await device.send('Keyboard options', [optionsTx(o)]);
  if (r) markApplied('options', o);
  return !!r;
}

export async function syncClock() {
  return !!(await device.send('Clock sync', [clockTx(new Date())]));
}

export async function uploadScreen(blob: Uint8Array) {
  return !!(await device.send('Screen upload', [lcdUploadTx(blob)]));
}

/** Sends a whole saved profile: options, both key layers, macros, then its lighting. */
export async function applyProfile(doc: Doc, active: 'lighting' | 'perKey') {
  const steps: [string, () => Promise<boolean>][] = [
    ['options', applyOptions],
    ['top layer', () => applyLayer('top')],
    ['Fn layer', () => applyLayer('fn')],
    ['macros', applyMacros],
    ['lighting', () => (active === 'perKey' ? applyPerKey(doc.perKey) : applyLighting(doc.lighting))],
  ];
  for (const [name, run] of steps) {
    if (!(await run())) { device.log('error', `Profile stopped at ${name}.`); return false; }
  }
  return true;
}
