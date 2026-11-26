// Whether the stage shows the keyboard in 3D: remembered on this computer and shared by the Effects and Per-key pages.
// Also whether 3D can work here at all, and why not (no WebGL, or the graphics driver dropped it); once blocked, the
// switch stays off with the reason on it until the app is reloaded.
import { useSyncExternalStore } from 'react';

const KEY = 'ea75.view3d';
const subs = new Set<() => void>();
let snap: { on: boolean; blocked: string | null } = {
  on: (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })(),
  blocked: null,
};
const emit = (next: typeof snap) => { snap = next; subs.forEach((f) => f()); };

function webglMissing(): string | null {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') ?? c.getContext('webgl');
    if (!gl) return 'This browser has no WebGL, so the 3D view is off.';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return null;
  } catch {
    return 'This browser has no WebGL, so the 3D view is off.';
  }
}

export function setView3D(on: boolean) {
  if (on && snap.blocked) return;
  const why = on ? webglMissing() : null;
  if (why) { block3D(why); return; }
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* private mode: not remembered */ }
  emit({ ...snap, on });
}

export function block3D(why: string) {
  emit({ on: false, blocked: why });
}

export function useView3D() {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => snap);
}

/** Starts fetching the 3D chunk, e.g. when the pointer reaches the switch. */
export const preload3D = () => { void import('./Keyboard3D.tsx'); };
