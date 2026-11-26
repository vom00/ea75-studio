// Packet builders checked against bytes and checksums the keyboard itself returned (analysis/phase3/PHASE3.md).
import { describe, expect, it } from 'vitest';
import { Op, PACKET_LEN, TABLE_BYTES } from '../src/protocol/constants.ts';
import { KEYS } from '../src/protocol/layout.ts';
import {
  clockPacket, clockTx, keyLayerTable, keyLayerTx, lightingPacket, lightingTx, macroImage, macrosTx, MACRO, macroBytesUsed,
  optionsPacket, parseTable, perKeyModePacket, perKeyTable, perKeyTx, readPerKeyTx, streamFrameTx, STREAM, lcdUploadTx,
} from '../src/protocol/packets.ts';
import { encodeAction, Mod } from '../src/protocol/keycodes.ts';
import { Runner } from '../src/protocol/runner.ts';
import type { HidLink } from '../src/protocol/runner.ts';
import { demoLink } from '../src/lib/device.ts';

const sum = (b: Uint8Array) => b.reduce((n, v) => n + v, 0) & 0xffff;
const hex = (b: Uint8Array, n = b.length) => Array.from(b.subarray(0, n), (v) => v.toString(16).padStart(2, '0')).join(' ');

describe('lighting (device-verified)', () => {
  it('per-key mode packet sums to the keyboard checksum 0x0184', () => {
    const p = perKeyModePacket(5);
    expect(p[0]).toBe(0x80);
    expect(p[9]).toBe(5);
    expect([p[14], p[15]]).toEqual([0xaa, 0x55]);
    expect(sum(p)).toBe(0x0184);
  });

  it('all keys #00B4FF table sums to 0x99CA', () => {
    const colors = new Map(KEYS.map((k) => [k.led, { r: 0x00, g: 0xb4, b: 0xff }]));
    const t = perKeyTable(colors);
    expect(t.length).toBe(TABLE_BYTES);
    expect(sum(t)).toBe(0x99ca);
    expect([t[TABLE_BYTES - 2], t[TABLE_BYTES - 1]]).toEqual([0xaa, 0x55]);
    // entry at 4*led = [led R G B]
    expect(Array.from(t.subarray(4 * 39, 4 * 39 + 4))).toEqual([39, 0x00, 0xb4, 0xff]);
  });

  it('SingleOff rainbow B5 S5 packet matches the echo and sums to 0x0257', () => {
    const p = lightingPacket({ mode: 3, color: { r: 0x22, g: 0x2a, b: 0xfe }, rainbow: true, brightness: 5, speed: 5, direction: 0 });
    expect(hex(p, 16)).toBe('03 22 2a fe 00 00 00 00 01 05 05 00 00 00 aa 55');
    expect(sum(p)).toBe(0x0257);
  });

  it('frames lighting as begin, header, data, commit, apply', () => {
    const tx = lightingTx({ mode: 1, color: { r: 1, g: 2, b: 3 }, rainbow: false, brightness: 3, speed: 2, direction: 0 });
    expect(tx.steps.map((s) => s.kind === 'cmd' ? `04 ${s.bytes[1].toString(16)}` : s.kind)).toEqual(['04 18', '04 13', 'data', '04 2', '04 f0']);
    const h = tx.steps[1];
    expect(h.kind === 'cmd' && [h.bytes[8], h.bytes[9]]).toEqual([1, 0]);
  });

  it('per-key write is two transactions, the table in 9 packets', () => {
    const [mode, table] = perKeyTx(new Map(), 4);
    expect(mode.op).toBe(Op.Lighting);
    expect(table.op).toBe(Op.PerKeyTable);
    expect(table.steps.filter((s) => s.kind === 'data')).toHaveLength(9);
  });

  it('parses a read-back table', () => {
    const t = perKeyTable(new Map([[1, { r: 9, g: 8, b: 7 }], [120, { r: 1, g: 2, b: 3 }]]));
    const m = parseTable(t);
    expect(m.get(1)).toEqual({ r: 9, g: 8, b: 7 });
    expect(m.get(120)).toEqual({ r: 1, g: 2, b: 3 });
    expect(m.has(2)).toBe(false);
  });

  it('clamps out-of-range values and keeps off mode empty', () => {
    const p = lightingPacket({ mode: 0, color: { r: 255, g: 255, b: 255 }, rainbow: true, brightness: 9, speed: 9, direction: 9 });
    expect(hex(p, 16)).toBe('00 00 00 00 00 00 00 00 00 00 00 00 00 00 aa 55');
    const q = lightingPacket({ mode: 10, color: { r: 300, g: -5, b: 12.6 }, rainbow: false, brightness: 9, speed: -1, direction: 7 });
    expect(Array.from(q.subarray(0, 12))).toEqual([10, 255, 0, 13, 0, 0, 0, 0, 0, 5, 0, 3]);
  });
});

describe('clock (capture-verified layout)', () => {
  it('encodes date, time and weekday', () => {
    const d = new Date(2026, 10, 25, 14, 3, 9); // Wed 25 Nov 2026
    const p = clockPacket(d, 1);
    expect(hex(p, 11)).toBe('00 01 5a 1a 0b 19 0e 03 09 00 03');
    expect([p[62], p[63]]).toEqual([0xaa, 0x55]);
    const tx = clockTx(d);
    expect(tx.op).toBe(Op.Clock);
    expect(tx.steps.every((s) => s.kind !== 'cmd' && s.kind !== 'data' ? true : s.ack)).toBe(true);
  });
});

describe('live stream (from the official app code, device-verified)', () => {
  it('packs [led R G B] into 8 unacked packets between an acked header and commit', () => {
    const tx = streamFrameTx(new Map([[5, { r: 10, g: 20, b: 30 }], [99, { r: 1, g: 2, b: 3 }]]));
    expect(tx.steps).toHaveLength(1 + STREAM.PACKETS + 1);
    const [head, ...rest] = tx.steps;
    const commit = rest.pop()!;
    expect(head.kind === 'cmd' && head.ack && head.bytes[1] === Op.Stream && head.bytes[8] === 8).toBe(true);
    expect(commit.kind === 'cmd' && commit.bytes[1] === Op.Commit).toBe(true);
    expect(rest.every((s) => s.kind === 'data' && !s.ack && s.pace === STREAM.DATA_PACE)).toBe(true);
    const first = rest[0].kind === 'data' ? rest[0].bytes : new Uint8Array();
    expect(Array.from(first.subarray(0, 8))).toEqual([5, 10, 20, 30, 99, 1, 2, 3]);
  });
});

describe('options, key layers, macros (prior-art layouts)', () => {
  it('options packet', () => {
    const p = optionsPacket({ disableAltTab: true, disableAltF4: false, disableWin: true, fnSwitch: false, sleep: 1, response: 2 });
    expect(hex(p, 9)).toBe('00 01 01 00 01 00 01 00 02');
    expect([p[62], p[63]]).toEqual([0xaa, 0x55]);
  });

  it('key action encodings', () => {
    expect(hex(encodeAction({ kind: 'default' }))).toBe('00 00 00 00');
    expect(hex(encodeAction({ kind: 'disabled' }))).toBe('05 03 00 00');
    expect(hex(encodeAction({ kind: 'key', mods: Mod.Ctrl | Mod.Shift, code: 0x29 }))).toBe('02 03 29 00');
    expect(hex(encodeAction({ kind: 'key', mods: 0, code: 0xe1 }))).toBe('02 02 00 00');
    expect(hex(encodeAction({ kind: 'mouse', fn: 'wheelDown' }))).toBe('01 03 ff 00');
    expect(hex(encodeAction({ kind: 'media', usage: 0x192 }))).toBe('03 92 01 00');
    expect(hex(encodeAction({ kind: 'macro', slot: 2, mode: 'repeat', count: 5 }))).toBe('06 02 01 05');
    expect(hex(encodeAction({ kind: 'multi', codes: [0xe0, 0xe2, 0x4c] }))).toBe('07 e0 e2 4c');
  });

  it('layer table puts entries at 4*index and writes 9 packets', () => {
    const t = keyLayerTable(new Map([[38, { kind: 'disabled' }]]));
    expect(hex(t.subarray(38 * 4, 38 * 4 + 4))).toBe('05 03 00 00');
    expect(keyLayerTx('fn', new Map()).op).toBe(Op.KeyLayerFn);
    expect(keyLayerTx('top', new Map()).steps.filter((s) => s.kind === 'data')).toHaveLength(9);
  });

  it('macro image: directory, record header, steps, page count', () => {
    const img = macroImage([{ name: 'a', steps: [{ event: 'keyDown', code: 4, delayMs: 30 }, { event: 'keyUp', code: 4, delayMs: 12 }] }]);
    expect([img[0], img[1]]).toEqual([0x90, 0x01]); // first record at offset 400
    expect([img[400], img[401]]).toEqual([4, 0]); // 2 steps -> 4 events
    expect(hex(img.subarray(408, 424))).toBe('00 00 04 b0 1e 00 00 50 00 00 04 30 0c 00 00 50');
    // 424 bytes -> 424/64 = 6 rem 40 -> 6 + 2 pages
    expect(img.length).toBe(8 * PACKET_LEN);
    expect([img[img.length - 2], img[img.length - 1]]).toEqual([0xaa, 0x55]);
    expect(macroBytesUsed([{ name: 'a', steps: [{ event: 'keyDown', code: 4, delayMs: 30 }] }])).toBe(16);
  });

  it('macro limits', () => {
    const big = [{ name: 'x', steps: Array.from({ length: MACRO.BUDGET / 8 }, () => ({ event: 'keyDown' as const, code: 4, delayMs: 10 })) }];
    expect(() => macroImage(big)).toThrow(/bytes/);
    const tx = macrosTx([{ name: 'a', steps: [{ event: 'keyDown', code: 4, delayMs: 30 }] }]);
    expect(tx.steps[0].kind === 'cmd' && tx.steps[0].bytes[1]).toBe(Op.MacroBegin);
  });
});

describe('LCD upload framing', () => {
  it('needs whole 4 KiB pages', () => {
    expect(() => lcdUploadTx(new Uint8Array(100))).toThrow();
    const tx = lcdUploadTx(new Uint8Array(4096 * 3));
    expect(tx.steps.filter((s) => s.kind === 'page')).toHaveLength(3);
    const h = tx.steps[1];
    expect(h.kind === 'cmd' && [h.bytes[1], h.bytes[2], h.bytes[8]]).toEqual([Op.LcdUpload, 1, 3]);
  });
});

describe('runner against the simulated keyboard', () => {
  it('checks the commit checksum like the real keyboard reports it', async () => {
    const r = new Runner(demoLink(), { delayMs: 0 });
    const res = await r.run(lightingTx({ mode: 3, color: { r: 0x22, g: 0x2a, b: 0xfe }, rainbow: true, brightness: 5, speed: 5, direction: 0 }));
    expect(res.checksum).toBe(0x0257);
    const [, t] = await r.runAll(perKeyTx(new Map(KEYS.map((k) => [k.led, { r: 0, g: 0xb4, b: 0xff }])), 5));
    expect(t.checksum).toBe(0x99ca);
  });

  it('throws on a checksum mismatch and closes the transaction', async () => {
    const sent: number[] = [];
    const base = demoLink();
    const link: HidLink = {
      async sendFeature(d) { sent.push(d[1]); return base.sendFeature(d); },
      async receiveFeature() { const r = await base.receiveFeature(); if (r[1] === Op.Commit && r[3] === 1) r[4] ^= 0xff; return r; },
    };
    const r = new Runner(link, { delayMs: 0 });
    await expect(r.run(lightingTx({ mode: 1, color: { r: 1, g: 1, b: 1 }, rainbow: false, brightness: 1, speed: 1, direction: 0 }))).rejects.toThrow(/checksum/);
  });

  it('reads the table back through 04 F5', async () => {
    const r = new Runner(demoLink(), { delayMs: 0 });
    const res = await r.run(readPerKeyTx());
    expect(res.table?.length).toBe(9 * PACKET_LEN);
  });

  it('announces the 9 packets it reads back in the 04 F5 header (CAPTURE; without it the keyboard stalls)', () => {
    const head = readPerKeyTx().steps[0];
    expect(head.kind === 'cmd' && head.bytes[8]).toBe(9);
  });

  it('uploads screen pages on the second interface and still gets the commit ack', async () => {
    const pages: number[] = [];
    const base = demoLink();
    const r = new Runner({ ...base, writePage: async (d) => { pages.push(d.length); } }, { delayMs: 0 });
    const res = await r.run(lcdUploadTx(new Uint8Array(4096 * 2)));
    expect(pages).toEqual([4096, 4096]);
    expect(res.warnings).toEqual([]);
  });
});
