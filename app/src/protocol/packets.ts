// Pure packet builders. Each returns a Transaction (see transaction.ts); nothing here talks to a device.
// Byte layouts and evidence: analysis/PROTOCOL.md.
import { LIGHT, MAX_LEVEL, Op, PACKET_LEN, PAGE_LEN, PER_KEY_MODE, TABLE_BYTES, TABLE_PACKETS } from './constants.ts';
import { encodeAction } from './keycodes.ts';
import type { KeyAction } from './keycodes.ts';
import type { Step, Transaction } from './transaction.ts';

export interface RGB { r: number; g: number; b: number }

export interface LightingSettings {
  /** 0 = off, 1-19 onboard effects. */
  mode: number;
  color: RGB;
  rainbow: boolean;
  brightness: number; // 0-5
  speed: number; // 0-5
  direction: number; // 0-3 (meaning per effect, see effects.ts)
}

export interface KeyboardOptions {
  disableAltTab: boolean;
  disableAltF4: boolean;
  disableWin: boolean;
  /** CAPTURE: the maker's "Momentary / Toggle" switch; true = Toggle. */
  fnSwitch: boolean;
  /** 0 = never, 1 = 1 min (both CAPTURE), 2 = 5 min, 3 = 30 min (official UI order). */
  sleep: number;
  /** Key response level as the official app stores it. */
  response: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));

/** 04 OP ARG 00 00 00 00 00 CNT_LO CNT_HI, zero-padded to 64 bytes. */
export function header(op: number, arg = 0, count = 0): Uint8Array {
  const p = new Uint8Array(PACKET_LEN);
  p[0] = 0x04;
  p[1] = op;
  p[2] = arg;
  p[8] = count & 0xff;
  p[9] = (count >> 8) & 0xff;
  return p;
}

const cmd = (bytes: Uint8Array, ack = true): Step => ({ kind: 'cmd', bytes, ack });
const data = (bytes: Uint8Array, ack = true): Step => ({ kind: 'data', bytes, ack });

/**
 * The write shape seen on the wire (clock capture): every packet is followed by a GetFeature read-back.
 * begin, header(count), data x count, commit [, apply].
 */
function framed(name: string, op: number, payload: Uint8Array[], opts: { arg?: number; apply?: boolean; begin?: number } = {}): Transaction {
  const steps: Step[] = [cmd(header(opts.begin ?? Op.Begin)), cmd(header(op, opts.arg ?? 0, payload.length))];
  for (const p of payload) steps.push(data(p));
  steps.push(cmd(header(Op.Commit)));
  if (opts.apply) steps.push(cmd(header(Op.Apply)));
  return { name, op, steps };
}

// ------------------------------------------------------------------ lighting

export function lightingPacket(s: LightingSettings): Uint8Array {
  const p = new Uint8Array(PACKET_LEN);
  p[LIGHT.MODE] = clamp(s.mode, 0, 19);
  if (p[LIGHT.MODE] !== 0) {
    p[LIGHT.R] = clamp(s.color.r, 0, 255);
    p[LIGHT.G] = clamp(s.color.g, 0, 255);
    p[LIGHT.B] = clamp(s.color.b, 0, 255);
    p[LIGHT.RAINBOW] = s.rainbow ? 1 : 0;
    p[LIGHT.BRIGHT] = clamp(s.brightness, 0, MAX_LEVEL);
    p[LIGHT.SPEED] = clamp(s.speed, 0, MAX_LEVEL);
    p[LIGHT.DIR] = clamp(s.direction, 0, 3);
  }
  p[LIGHT.TRAILER] = 0xaa;
  p[LIGHT.TRAILER + 1] = 0x55;
  return p;
}

export function lightingTx(s: LightingSettings): Transaction {
  return framed(`Lighting: mode ${s.mode}`, Op.Lighting, [lightingPacket(s)], { apply: true });
}

// ------------------------------------------------------------------ per-key colors

export function perKeyModePacket(brightness: number): Uint8Array {
  const p = new Uint8Array(PACKET_LEN);
  p[LIGHT.MODE] = PER_KEY_MODE;
  p[LIGHT.BRIGHT] = clamp(brightness, 0, MAX_LEVEL);
  p[LIGHT.TRAILER] = 0xaa;
  p[LIGHT.TRAILER + 1] = 0x55;
  return p;
}

/** 576-byte table: entry i (bytes 4i..4i+3) = [i R G B] for LED index i; LEDs not given are black. */
export function perKeyTable(colors: ReadonlyMap<number, RGB>): Uint8Array {
  const t = new Uint8Array(TABLE_BYTES);
  for (const [led, c] of colors) {
    if (led < 1 || led * 4 + 3 >= TABLE_BYTES - 2) continue;
    t[led * 4] = led;
    t[led * 4 + 1] = clamp(c.r, 0, 255);
    t[led * 4 + 2] = clamp(c.g, 0, 255);
    t[led * 4 + 3] = clamp(c.b, 0, 255);
  }
  t[TABLE_BYTES - 2] = 0xaa;
  t[TABLE_BYTES - 1] = 0x55;
  return t;
}

const split = (buf: Uint8Array, size = PACKET_LEN) => {
  const out: Uint8Array[] = [];
  for (let i = 0; i < buf.length; i += size) out.push(buf.slice(i, i + size));
  return out;
};

/** Two transactions: switch to per-key mode, then write the color table. */
export function perKeyTx(colors: ReadonlyMap<number, RGB>, brightness: number): Transaction[] {
  return [
    framed('Per-key mode', Op.Lighting, [perKeyModePacket(brightness)], { apply: true }),
    framed('Per-key colors', Op.PerKeyTable, split(perKeyTable(colors)), { apply: true }),
  ];
}

/** 04 F5 read of the live per-key table (no begin). */
export function readPerKeyTx(): Transaction {
  return {
    name: 'Read live colors',
    op: Op.ReadPerKey,
    // CAPTURE: the official app puts the packet count (9) in the header. Without it the keyboard refuses the closing
    // commit and then every command for 1-2 s (what we saw before the capture, PROTOCOL.md §4.2).
    steps: [cmd(header(Op.ReadPerKey, 0, TABLE_PACKETS)), { kind: 'readTable', max: TABLE_PACKETS }, cmd(header(Op.Commit))],
  };
}

/** Parses a table read back with 04 F5 into LED index -> color. */
export function parseTable(t: Uint8Array): Map<number, RGB> {
  const m = new Map<number, RGB>();
  for (let i = 0; i + 3 < t.length - 2; i += 4) {
    const led = t[i];
    if (led !== i / 4 || led === 0) continue;
    m.set(led, { r: t[i + 1], g: t[i + 2], b: t[i + 3] });
  }
  return m;
}

// ------------------------------------------------------------------ options

export function optionsPacket(o: KeyboardOptions): Uint8Array {
  const p = new Uint8Array(PACKET_LEN);
  p[1] = 0x01;
  p[2] = o.disableAltTab ? 1 : 0;
  p[3] = o.disableAltF4 ? 1 : 0;
  p[4] = o.disableWin ? 1 : 0;
  p[5] = o.fnSwitch ? 1 : 0;
  p[6] = clamp(o.sleep, 0, 3);
  p[8] = clamp(o.response, 0, 5);
  p[62] = 0xaa;
  p[63] = 0x55;
  return p;
}

export function optionsTx(o: KeyboardOptions): Transaction {
  return framed('Keyboard options', Op.Options, [optionsPacket(o)], { arg: 1 });
}

// ------------------------------------------------------------------ key layers

export const LAYER_MAX_INDEX = 142;

/** Whole-layer table: entry at bytes 4*index for each key index; missing keys = firmware default. */
export function keyLayerTable(actions: ReadonlyMap<number, KeyAction>): Uint8Array {
  const t = new Uint8Array(TABLE_BYTES);
  for (const [index, a] of actions) {
    if (index < 1 || index > LAYER_MAX_INDEX) continue;
    t.set(encodeAction(a), index * 4);
  }
  t[TABLE_BYTES - 2] = 0xaa;
  t[TABLE_BYTES - 1] = 0x55;
  return t;
}

export function keyLayerTx(layer: 'top' | 'fn', actions: ReadonlyMap<number, KeyAction>): Transaction {
  const op = layer === 'fn' ? Op.KeyLayerFn : Op.KeyLayerTop;
  return framed(`Key layer: ${layer}`, op, split(keyLayerTable(actions)), { apply: true });
}

// ------------------------------------------------------------------ macros

export type MacroEvent = 'keyDown' | 'keyUp' | 'mouseDown' | 'mouseUp';
export interface MacroStep { event: MacroEvent; code: number; delayMs: number }
export interface Macro { name: string; steps: MacroStep[] }

export const MACRO = { MAX: 100, DIR_BYTES: 400, BUDGET: 0xa8c, MIN_DELAY: 10, MAX_DELAY: 0xffff } as const;
const EVENT_TYPE: Record<MacroEvent, number> = { keyDown: 0xb0, keyUp: 0x30, mouseDown: 0x90, mouseUp: 0x10 };

export const macroBytesUsed = (ms: readonly Macro[]) => (ms.reduce((n, m) => n + m.steps.length, 0) + ms.length) * 8;

/** Directory of 100 x [offset LE16, 00, 00] then records [events LE16, 6 x 00, events...]; AA 55 at the end. */
export function macroImage(macros: readonly Macro[]): Uint8Array {
  if (macros.length > MACRO.MAX) throw new Error(`At most ${MACRO.MAX} macros fit on the keyboard`);
  const used = macroBytesUsed(macros);
  if (used > MACRO.BUDGET) throw new Error(`Macros need ${used} of ${MACRO.BUDGET} bytes of keyboard memory`);
  const img = new Uint8Array(MACRO.DIR_BYTES + MACRO.BUDGET + 128);
  let off: number = MACRO.DIR_BYTES;
  macros.forEach((m, i) => {
    if (m.steps.length === 0) { img.fill(0xff, i * 4, i * 4 + 4); return; }
    img[i * 4] = off & 0xff;
    img[i * 4 + 1] = off >> 8;
    const events = m.steps.length * 2;
    img[off] = events & 0xff;
    img[off + 1] = events >> 8;
    let p = off + 8;
    for (const s of m.steps) {
      img[p + 2] = s.code & 0xff;
      img[p + 3] = EVENT_TYPE[s.event];
      const ms = clamp(s.delayMs, MACRO.MIN_DELAY, MACRO.MAX_DELAY);
      img[p + 4] = ms & 0xff;
      img[p + 5] = ms >> 8;
      img[p + 7] = 0x50;
      p += 8;
    }
    off = p;
  });
  const pages = Math.floor(off / PACKET_LEN) + (off % PACKET_LEN === 0 ? 1 : 2);
  const out = new Uint8Array(pages * PACKET_LEN);
  out.set(img.subarray(0, off));
  out[out.length - 2] = 0xaa;
  out[out.length - 1] = 0x55;
  return out;
}

export function macrosTx(macros: readonly Macro[]): Transaction {
  const pages = split(macroImage(macros));
  const steps: Step[] = [cmd(header(Op.MacroBegin)), cmd(header(Op.MacroData, 0, pages.length)), { kind: 'wait', ms: 30 }];
  for (const p of pages) steps.push(data(p, false));
  steps.push({ kind: 'wait', ms: 30 }, cmd(header(Op.Commit)));
  return { name: 'Macros', op: Op.MacroData, steps };
}

// ------------------------------------------------------------------ clock (CAPTURE-verified layout)

export function clockPacket(d: Date, slot = 1): Uint8Array {
  const p = new Uint8Array(PACKET_LEN);
  p[1] = slot & 0xff;
  p[2] = 0x5a;
  p[3] = d.getFullYear() % 100;
  p[4] = d.getMonth() + 1;
  p[5] = d.getDate();
  p[6] = d.getHours();
  p[7] = d.getMinutes();
  p[8] = d.getSeconds();
  p[10] = d.getDay(); // Sunday = 0
  p[62] = 0xaa;
  p[63] = 0x55;
  return p;
}

export function clockTx(d: Date, slot = 1): Transaction {
  return framed('Clock sync', Op.Clock, [clockPacket(d, slot)]);
}

// ------------------------------------------------------------------ real-time stream (CODE: 0x427f90 / 0x4328c0)

export const STREAM = { PACKETS: 8, BYTES: 512, MAX_ENTRIES: 128, CMD_PACE: 5, DATA_PACE: 2 } as const;

/**
 * One live frame: 04 20 .. CNT=8 (acked), 512 bytes of packed [LED R G B] entries in 8 un-acked packets 2 ms apart,
 * then 04 02. No begin, no apply, no trailer. The official app scales each channel by a 0-255 level before sending.
 */
export function streamFrameTx(colors: ReadonlyMap<number, RGB>): Transaction {
  const buf = new Uint8Array(STREAM.BYTES);
  let o = 0;
  for (const [led, c] of colors) {
    if (o >= STREAM.BYTES || led < 1 || led > 0xff) continue;
    buf[o] = led;
    buf[o + 1] = clamp(c.r, 0, 255);
    buf[o + 2] = clamp(c.g, 0, 255);
    buf[o + 3] = clamp(c.b, 0, 255);
    o += 4;
  }
  const steps: Step[] = [{ kind: 'cmd', bytes: header(Op.Stream, 0, STREAM.PACKETS), ack: true, pace: STREAM.CMD_PACE }];
  for (const p of split(buf)) steps.push({ kind: 'data', bytes: p, ack: false, pace: STREAM.DATA_PACE });
  steps.push({ kind: 'cmd', bytes: header(Op.Commit), ack: true, pace: STREAM.CMD_PACE });
  return { name: 'Live frame', op: Op.Stream, steps };
}

// ------------------------------------------------------------------ LCD upload

// CAPTURE: begin, 04 72 ARG .. CNT, the pages on the screen interface (each answered by the keyboard), commit; no apply.
// The official app put 0B in ARG (its library position, it seems); the keyboard also accepts our 01 (DEVICE).
export function lcdUploadTx(blob: Uint8Array, slot = 1): Transaction {
  if (blob.length === 0 || blob.length % PAGE_LEN !== 0) throw new Error('LCD blob must be whole 4 KiB pages');
  const pages = split(blob, PAGE_LEN);
  const steps: Step[] = [cmd(header(Op.Begin)), cmd(header(Op.LcdUpload, slot, pages.length))];
  for (const p of pages) steps.push({ kind: 'page', bytes: p });
  steps.push(cmd(header(Op.Commit)));
  return { name: `Screen upload (${pages.length} pages)`, op: Op.LcdUpload, steps };
}
