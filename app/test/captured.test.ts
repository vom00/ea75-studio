// Our packet builders against what the official app itself sent to the EA75 Max (passive hook capture, extracted
// into fixtures/captured.json by cli/capture-extract.ts). Every byte of every SetFeature must match.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { clockTx, keyLayerTx, lightingTx, macrosTx, optionsTx, readPerKeyTx } from '../src/protocol/packets.ts';
import type { KeyboardOptions, LightingSettings } from '../src/protocol/packets.ts';
import type { KeyAction } from '../src/protocol/keycodes.ts';
import type { Transaction } from '../src/protocol/transaction.ts';

const { cases } = JSON.parse(readFileSync(new URL('./fixtures/captured.json', import.meta.url), 'utf8')) as {
  cases: { id: string; what: string; packets: string[] }[];
};

const red = { r: 0xff, g: 0, b: 0 };
const light = (mode: number, direction: number): LightingSettings => ({ mode, color: red, rainbow: true, brightness: 5, speed: 3, direction });
const opts = (p: Partial<KeyboardOptions> = {}): KeyboardOptions =>
  ({ disableAltTab: false, disableAltF4: false, disableWin: false, fnSwitch: false, sleep: 1, response: 2, ...p });
const layer = (a?: KeyAction) => keyLayerTx('top', new Map(a ? [[95, a]] : []));

const BUILD: Record<string, () => Transaction> = {
  clock: () => clockTx(new Date(2026, 10, 25, 16, 39, 37)),
  'light-singleoff': () => lightingTx({ mode: 3, color: { r: 0xfe, g: 0x2a, b: 0x22 }, rainbow: true, brightness: 5, speed: 5, direction: 0 }),
  read: () => readPerKeyTx(),
  'scroll-dir0': () => lightingTx(light(10, 0)),
  'scroll-up': () => lightingTx(light(10, 2)),
  'scroll-down': () => lightingTx(light(10, 3)),
  'roll-right': () => lightingTx(light(11, 0)),
  'roll-left': () => lightingTx(light(11, 1)),
  'opt-win': () => optionsTx(opts({ disableWin: true })),
  'opt-none': () => optionsTx(opts()),
  'opt-altf4': () => optionsTx(opts({ disableAltF4: true })),
  'opt-alttab': () => optionsTx(opts({ disableAltTab: true })),
  'opt-nosleep': () => optionsTx(opts({ sleep: 0 })),
  'opt-level1': () => optionsTx(opts({ response: 1 })),
  'opt-fntoggle': () => optionsTx(opts({ fnSwitch: true })),
  'layer-pause': () => layer({ kind: 'key', mods: 0, code: 0x48 }),
  'layer-disabled': () => layer({ kind: 'disabled' }),
  'layer-default': () => layer(),
  'macro-a': () => macrosTx([{ name: 'New Macro 1', steps: [{ event: 'keyDown', code: 0x04, delayMs: 10 }, { event: 'keyUp', code: 0x04, delayMs: 10 }] }]),
};

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

describe('packets match the official app (CAPTURE)', () => {
  it('has a builder for every captured case', () => {
    expect(cases.map((c) => c.id).sort()).toEqual(Object.keys(BUILD).sort());
  });
  for (const c of cases) {
    it(`${c.id}: ${c.what}`, () => {
      const ours = BUILD[c.id]().steps.flatMap((s) => (s.kind === 'cmd' || s.kind === 'data' ? [hex(s.bytes)] : []));
      expect(ours).toEqual(c.packets);
    });
  }
});
