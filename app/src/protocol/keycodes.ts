// Key actions for the remap tables (ops 0x11 / 0x27): one 4-byte entry per key index.
// Entry encodings are documented in analysis/PROTOCOL.md §4 (PRIOR, confirmed per entry by the capture where noted).

export type MouseFn = 'left' | 'right' | 'middle' | 'double' | 'back' | 'forward' | 'wheelUp' | 'wheelDown';
export type MacroMode = 'once' | 'repeat' | 'toggle' | 'hold' | 'click';

export type KeyAction =
  | { kind: 'default' }
  | { kind: 'disabled' }
  | { kind: 'key'; mods: number; code: number }
  | { kind: 'mouse'; fn: MouseFn }
  | { kind: 'media'; usage: number }
  | { kind: 'macro'; slot: number; mode: MacroMode; count: number }
  | { kind: 'multi'; codes: number[] };

/** Modifier bits (HID boot-report order). */
export const Mod = { Ctrl: 0x01, Shift: 0x02, Alt: 0x04, Win: 0x08, RCtrl: 0x10, RShift: 0x20, RAlt: 0x40, RWin: 0x80 } as const;

const MOUSE: Record<MouseFn, [number, number]> = {
  left: [0x01, 0x01], right: [0x01, 0x02], middle: [0x01, 0x04], double: [0x01, 0x03],
  forward: [0x01, 0x08], back: [0x01, 0x10], wheelUp: [0x03, 0x01], wheelDown: [0x03, 0xff],
};
const MACRO_MODE: Record<MacroMode, number> = { once: 0, repeat: 1, toggle: 2, hold: 3, click: 4 };

export function encodeAction(a: KeyAction): Uint8Array {
  const e = new Uint8Array(4);
  switch (a.kind) {
    case 'default':
      break;
    case 'disabled':
      e[0] = 0x05; e[1] = 0x03;
      break;
    case 'key':
      e[0] = 0x02;
      if (a.mods === 0 && a.code >= 0xe0 && a.code <= 0xe7) e[1] = 1 << (a.code - 0xe0); // bare modifier
      else { e[1] = a.mods & 0xff; e[2] = a.code & 0xff; }
      break;
    case 'mouse': {
      const [hi, lo] = MOUSE[a.fn];
      e[0] = 0x01; e[1] = hi; e[2] = lo;
      break;
    }
    case 'media':
      e[0] = 0x03; e[1] = a.usage & 0xff; e[2] = (a.usage >> 8) & 0xff;
      break;
    case 'macro':
      e[0] = 0x06; e[1] = clamp(a.slot, 0, 99); e[2] = MACRO_MODE[a.mode];
      e[3] = a.mode === 'repeat' ? clamp(a.count, 1, 255) : 0;
      break;
    case 'multi':
      e[0] = 0x07;
      a.codes.slice(0, 3).forEach((c, i) => (e[1 + i] = c & 0xff));
      break;
  }
  return e;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));

/** HID keyboard usages (page 0x07) offered in the remap picker. */
export const HID_KEYS: readonly { name: string; code: number }[] = (() => {
  const l: { name: string; code: number }[] = [];
  for (let i = 0; i < 26; i++) l.push({ name: String.fromCharCode(65 + i), code: 0x04 + i });
  for (let i = 1; i <= 9; i++) l.push({ name: String(i), code: 0x1d + i });
  l.push({ name: '0', code: 0x27 });
  const named: [string, number][] = [
    ['Enter', 0x28], ['Esc', 0x29], ['Backspace', 0x2a], ['Tab', 0x2b], ['Space', 0x2c], ['-', 0x2d], ['=', 0x2e],
    ['[', 0x2f], [']', 0x30], ['\\', 0x31], [';', 0x33], ["'", 0x34], ['`', 0x35], [',', 0x36], ['.', 0x37], ['/', 0x38],
    ['Caps Lock', 0x39],
  ];
  for (const [n, c] of named) l.push({ name: n, code: c });
  for (let i = 1; i <= 12; i++) l.push({ name: `F${i}`, code: 0x39 + i });
  const nav: [string, number][] = [
    ['Print Screen', 0x46], ['Scroll Lock', 0x47], ['Pause', 0x48], ['Insert', 0x49], ['Home', 0x4a], ['Page Up', 0x4b],
    ['Delete', 0x4c], ['End', 0x4d], ['Page Down', 0x4e], ['Right', 0x4f], ['Left', 0x50], ['Down', 0x51], ['Up', 0x52],
    ['Num Lock', 0x53], ['Num /', 0x54], ['Num *', 0x55], ['Num -', 0x56], ['Num +', 0x57], ['Num Enter', 0x58],
    ['Num 1', 0x59], ['Num 2', 0x5a], ['Num 3', 0x5b], ['Num 4', 0x5c], ['Num 5', 0x5d], ['Num 6', 0x5e], ['Num 7', 0x5f],
    ['Num 8', 0x60], ['Num 9', 0x61], ['Num 0', 0x62], ['Num .', 0x63], ['Menu', 0x65],
  ];
  for (const [n, c] of nav) l.push({ name: n, code: c });
  for (let i = 13; i <= 24; i++) l.push({ name: `F${i}`, code: 0x68 + i - 13 });
  const mods: [string, number][] = [
    ['Left Ctrl', 0xe0], ['Left Shift', 0xe1], ['Left Alt', 0xe2], ['Left Win', 0xe3],
    ['Right Ctrl', 0xe4], ['Right Shift', 0xe5], ['Right Alt', 0xe6], ['Right Win', 0xe7], ['Fn', 0xaf],
  ];
  for (const [n, c] of mods) l.push({ name: n, code: c });
  return l;
})();

/** Consumer usages (page 0x0C) the keyboard can send from a remapped key. */
export const MEDIA_KEYS: readonly { name: string; usage: number; group: 'Media' | 'Launch' | 'Browser' }[] = [
  { name: 'Play / Pause', usage: 0xcd, group: 'Media' }, { name: 'Stop', usage: 0xb7, group: 'Media' },
  { name: 'Previous track', usage: 0xb6, group: 'Media' }, { name: 'Next track', usage: 0xb5, group: 'Media' },
  { name: 'Volume up', usage: 0xe9, group: 'Media' }, { name: 'Volume down', usage: 0xea, group: 'Media' },
  { name: 'Mute', usage: 0xe2, group: 'Media' },
  { name: 'Calculator', usage: 0x192, group: 'Launch' }, { name: 'Mail', usage: 0x18a, group: 'Launch' },
  { name: 'Media player', usage: 0x183, group: 'Launch' }, { name: 'My Computer', usage: 0x194, group: 'Launch' },
  { name: 'Browser home', usage: 0x223, group: 'Browser' }, { name: 'Browser back', usage: 0x224, group: 'Browser' },
  { name: 'Browser forward', usage: 0x225, group: 'Browser' }, { name: 'Browser refresh', usage: 0x227, group: 'Browser' },
  { name: 'Browser stop', usage: 0x226, group: 'Browser' }, { name: 'Browser search', usage: 0x221, group: 'Browser' },
  { name: 'Browser favorites', usage: 0x22a, group: 'Browser' },
];

/** Windows shortcuts the official app offers, expressed as plain key + modifier entries. */
export const WINDOWS_SHORTCUTS: readonly { name: string; action: KeyAction }[] = [
  { name: 'Show desktop', action: { kind: 'key', mods: Mod.Win, code: 0x07 } }, // Win+D
  { name: 'Lock computer', action: { kind: 'key', mods: Mod.Win, code: 0x0f } }, // Win+L
  { name: 'Close window', action: { kind: 'key', mods: Mod.Alt, code: 0x3d } }, // Alt+F4
  { name: 'Switch window', action: { kind: 'key', mods: Mod.Alt, code: 0x2b } }, // Alt+Tab
  { name: 'File Explorer', action: { kind: 'key', mods: Mod.Win, code: 0x08 } }, // Win+E
  { name: 'Task Manager', action: { kind: 'key', mods: Mod.Ctrl | Mod.Shift, code: 0x29 } }, // Ctrl+Shift+Esc
  { name: 'Copy', action: { kind: 'key', mods: Mod.Ctrl, code: 0x06 } },
  { name: 'Paste', action: { kind: 'key', mods: Mod.Ctrl, code: 0x19 } },
  { name: 'Undo', action: { kind: 'key', mods: Mod.Ctrl, code: 0x1d } },
  { name: 'Screenshot (Snip)', action: { kind: 'key', mods: Mod.Win | Mod.Shift, code: 0x16 } }, // Win+Shift+S
];

export const MOUSE_FNS: readonly { fn: MouseFn; name: string }[] = [
  { fn: 'left', name: 'Left click' }, { fn: 'right', name: 'Right click' }, { fn: 'middle', name: 'Middle click' },
  { fn: 'double', name: 'Double click' }, { fn: 'back', name: 'Back (button 4)' }, { fn: 'forward', name: 'Forward (button 5)' },
  { fn: 'wheelUp', name: 'Wheel up' }, { fn: 'wheelDown', name: 'Wheel down' },
];

export function keyName(code: number): string {
  return HID_KEYS.find((k) => k.code === code)?.name ?? `0x${code.toString(16)}`;
}

export function describeAction(a: KeyAction, macroNames: readonly string[] = []): string {
  switch (a.kind) {
    case 'default': return 'Default';
    case 'disabled': return 'Disabled';
    case 'key': {
      const parts: string[] = [];
      if (a.mods & (Mod.Ctrl | Mod.RCtrl)) parts.push('Ctrl');
      if (a.mods & (Mod.Shift | Mod.RShift)) parts.push('Shift');
      if (a.mods & (Mod.Alt | Mod.RAlt)) parts.push('Alt');
      if (a.mods & (Mod.Win | Mod.RWin)) parts.push('Win');
      parts.push(keyName(a.code));
      return parts.join('+');
    }
    case 'mouse': return MOUSE_FNS.find((m) => m.fn === a.fn)?.name ?? 'Mouse';
    case 'media': return MEDIA_KEYS.find((m) => m.usage === a.usage)?.name ?? `Consumer 0x${a.usage.toString(16)}`;
    case 'macro': return `${macroNames[a.slot] ?? `Macro ${a.slot + 1}`}${a.mode === 'repeat' ? ` ×${a.count}` : a.mode === 'once' ? '' : ` (${a.mode})`}`;
    case 'multi': return a.codes.map(keyName).join(' + ');
  }
}
