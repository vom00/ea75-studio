// Text -> macro key presses, for a US layout. Characters a US keyboard can't type are skipped.
import type { MacroStep } from '../protocol/packets.ts';

const SHIFTED: Record<string, string> = { '!': '1', '@': '2', '#': '3', $: '4', '%': '5', '^': '6', '&': '7', '*': '8', '(': '9', ')': '0', _: '-', '+': '=', '{': '[', '}': ']', '|': '\\', ':': ';', '"': "'", '<': ',', '>': '.', '?': '/', '~': '`' };
const PLAIN: Record<string, number> = { '-': 0x2d, '=': 0x2e, '[': 0x2f, ']': 0x30, '\\': 0x31, ';': 0x33, "'": 0x34, '`': 0x35, ',': 0x36, '.': 0x37, '/': 0x38, ' ': 0x2c, '\n': 0x28, '\t': 0x2b };
const SHIFT = 0xe1;

export function charKey(ch: string): { code: number; shift: boolean } | null {
  if (/^[a-z]$/.test(ch)) return { code: 0x04 + ch.charCodeAt(0) - 97, shift: false };
  if (/^[A-Z]$/.test(ch)) return { code: 0x04 + ch.charCodeAt(0) - 65, shift: true };
  if (/^[1-9]$/.test(ch)) return { code: 0x1d + Number(ch), shift: false };
  if (ch === '0') return { code: 0x27, shift: false };
  if (PLAIN[ch] !== undefined) return { code: PLAIN[ch], shift: false };
  if (SHIFTED[ch]) { const b = charKey(SHIFTED[ch]); return b && { code: b.code, shift: true }; }
  return null;
}

export function textToSteps(text: string, delay: number): MacroStep[] {
  const out: MacroStep[] = [];
  for (const ch of text) {
    const k = charKey(ch);
    if (!k) continue;
    if (k.shift) out.push({ event: 'keyDown', code: SHIFT, delayMs: delay });
    out.push({ event: 'keyDown', code: k.code, delayMs: delay }, { event: 'keyUp', code: k.code, delayMs: delay });
    if (k.shift) out.push({ event: 'keyUp', code: SHIFT, delayMs: delay });
  }
  return out;
}
