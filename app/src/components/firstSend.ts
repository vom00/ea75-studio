// The one-time ask before the first real send of settings, key mapping, macros or a screen upload.
// Demo mode never sends, so it never asks there. Each "yes" is remembered in this browser, per kind.
// UI-side only: it decides whether a page calls the send action at all; the packets are unchanged.
import { device } from '../lib/device.ts';

export type SendKind = 'settings' | 'keymap' | 'macros' | 'screen';

const STORE = 'ea75.firstSendOk';
const WHAT: Record<SendKind, string> = {
  settings: 'the keyboard options (response time, Fn mode, locks, sleep)',
  keymap: 'a key layer (what every key sends)',
  macros: 'all macros (they replace the ones stored on the keyboard)',
  screen: 'a screen animation (it replaces the one stored on the keyboard)',
};

function answered(): Partial<Record<SendKind, true>> {
  try { return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Record<SendKind, true>>; } catch { return {}; }
}

/** True when the send may go ahead: Demo mode, every kind already approved here, or the person says yes now. */
export function okToSend(...kinds: SendKind[]): boolean {
  const conn = device.getSnapshot().conn;
  if (conn.kind === 'connected' && conn.demo) return true;
  const done = answered();
  const ask = kinds.filter((k) => !done[k]);
  if (!ask.length) return true;
  const lines = ask.map((k) => `• ${WHAT[k]}`).join('\n');
  const yes = window.confirm(
    `First send from this app to your EA75 Max:\n${lines}\n\nThe keyboard stores it and keeps it after unplugging. ` +
    'You can change it again at any time. This is asked once per kind.\n\nSend now?',
  );
  if (!yes) { device.log('info', 'Send cancelled.'); return false; }
  const next = { ...done };
  for (const k of ask) next[k] = true;
  localStorage.setItem(STORE, JSON.stringify(next));
  return true;
}
