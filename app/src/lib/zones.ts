import { KEYS } from '../protocol/layout.ts';

const byLabel = (...labels: string[]) => KEYS.filter((k) => labels.includes(k.label)).map((k) => k.led);
const where = (f: (k: (typeof KEYS)[number]) => boolean) => KEYS.filter(f).map((k) => k.led);

const ALPHA_HID = (h: number) => (h >= 0x04 && h <= 0x1d) || [0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38].includes(h) || (h >= 0x1e && h <= 0x27);
const MOD_HID = (h: number) => (h >= 0xe0 && h <= 0xe7) || [0xaf, 0x39, 0x2b, 0x28, 0x2a, 0x2c].includes(h);

export const ROWS = ['Function row', 'Number row', 'Top row', 'Home row', 'Bottom row', 'Space row'] as const;

export const ZONES: readonly { id: string; name: string; leds: number[] }[] = [
  { id: 'all', name: 'All keys', leds: KEYS.map((k) => k.led) },
  { id: 'alpha', name: 'Alphanumerics', leds: where((k) => ALPHA_HID(k.hid)) },
  { id: 'mods', name: 'Modifiers', leds: where((k) => MOD_HID(k.hid)) },
  { id: 'fkeys', name: 'F1-F12', leds: where((k) => k.hid >= 0x3a && k.hid <= 0x45) },
  { id: 'wasd', name: 'WASD', leds: byLabel('W', 'A', 'S', 'D') },
  { id: 'arrows', name: 'Arrows', leds: where((k) => k.hid >= 0x4f && k.hid <= 0x52) },
  { id: 'nav', name: 'Right column', leds: where((k) => [0x4c, 0x4a, 0x4d].includes(k.hid)) },
  ...ROWS.map((name, row) => ({ id: `row${row}`, name, leds: where((k) => k.row === row) })),
];
