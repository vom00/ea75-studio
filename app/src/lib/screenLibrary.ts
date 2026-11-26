// The animations uploaded to the keyboard's screen, kept in this browser (IndexedDB) so any of them can go back on the
// keyboard later. The keyboard itself holds one animation and can't be read back, so this list is the only record.
// Each entry: a small preview (frames at a third of the size) for the list, and the full frames stored separately.
import { useSyncExternalStore } from 'react';
import { LCD } from './lcdBlob.ts';

export interface SavedFrame { rgba: Uint8ClampedArray; delay: number }
export interface SavedAnim {
  id: string;
  name: string;
  created: number;
  /** Last time it went to the keyboard (0 if never). */
  uploadedAt: number;
  frameCount: number;
  repeat: number;
  dither: boolean;
  hash: string;
  /** Up to PREVIEW_MAX frames at PW x PH for the list. */
  preview: SavedFrame[];
}

export const PW = Math.round(LCD.W / 3); // 45
export const PH = LCD.H / 3; // 80
const PREVIEW_MAX = 24;
const DB = 'ea75-screen-library';
const META = 'meta';
const FRAMES = 'frames';
const ON_KEYBOARD = 'ea75.screen.onKeyboard';

let list: SavedAnim[] = [];
let loaded = false;
let onKeyboard: string | null = (typeof localStorage !== 'undefined' && localStorage.getItem(ON_KEYBOARD)) || null;
const listeners = new Set<() => void>();
let snapshot = { list, onKeyboard, loaded };
const emit = () => { snapshot = { list, onKeyboard, loaded }; listeners.forEach((l) => l()); };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore(META, { keyPath: 'id' });
      r.result.createObjectStore(FRAMES);
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function tx<T>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const t = db.transaction(stores, mode);
      const req = fn(t);
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

const byRecent = (a: SavedAnim, b: SavedAnim) => (b.uploadedAt || b.created) - (a.uploadedAt || a.created);

let loading: Promise<void> | null = null;
/** Reads the list once per page load; every caller waits for the same read. */
export function loadLibrary(): Promise<void> {
  return (loading ??= readLibrary());
}

async function readLibrary(): Promise<void> {
  try {
    const all = (await tx<SavedAnim[]>([META], 'readonly', (t) => t.objectStore(META).getAll())) ?? [];
    list = all.sort(byRecent);
  } finally {
    loaded = true;
    emit();
  }
  await rehashOld();
}

/** Entries saved before every pixel counted carry a shorter fingerprint; recompute it so they still match. */
async function rehashOld() {
  for (const old of list.filter((x) => x.hash.length !== 16)) {
    try {
      const frames = await loadFrames(old.id);
      if (!frames) continue;
      const next = { ...old, hash: framesHash(frames, old.repeat) };
      await tx([META], 'readwrite', (t) => { t.objectStore(META).put(next); });
      list = list.map((x) => (x.id === old.id ? { ...x, hash: next.hash } : x));
    } catch { /* stays as it was; it just won't match a new save */ }
  }
  emit();
}

export function useLibrary() {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => snapshot,
    () => snapshot,
  );
}

/**
 * A fingerprint of the frames, so uploading the same animation again updates its entry instead of adding one.
 * Every pixel counts (a one-pixel edit is a different animation); two 32-bit hashes keep accidental matches unlikely.
 */
export function framesHash(frames: readonly SavedFrame[], repeat: number): string {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  const mix = (v: number) => { a = Math.imul(a ^ v, 0x01000193); b = Math.imul(b ^ v, 0x85ebca6b) ^ (b >>> 13); };
  mix(frames.length); mix(repeat);
  for (const f of frames) {
    mix(f.delay);
    const src = f.rgba.byteOffset & 3 ? f.rgba.slice() : f.rgba;
    const px = new Uint32Array(src.buffer, src.byteOffset, src.byteLength >> 2);
    for (let i = 0; i < px.length; i++) mix(px[i]);
    for (let i = px.length << 2; i < src.length; i++) mix(src[i]);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

/** One frame at a third of the size (3 x 3 averages). */
export function shrink(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(PW * PH * 4);
  for (let y = 0; y < PH; y++) {
    for (let x = 0; x < PW; x++) {
      for (let c = 0; c < 3; c++) {
        let s = 0, n = 0;
        for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) {
          const sx = x * 3 + dx, sy = y * 3 + dy;
          if (sx < LCD.W && sy < LCD.H) { s += rgba[(sy * LCD.W + sx) * 4 + c]; n++; }
        }
        out[(y * PW + x) * 4 + c] = s / n;
      }
      out[(y * PW + x) * 4 + 3] = 255;
    }
  }
  return out;
}

/**
 * Shortens an animation longer than the screen holds by keeping evenly spaced frames. Each kept frame lasts as long
 * as the frames it stands for (up to LCD.MAX_DELAY), so the whole animation still plays, at a lower frame rate.
 */
export function fitFrames<F extends SavedFrame>(frames: readonly F[], max: number = LCD.MAX_FRAMES): F[] {
  if (frames.length <= max) return frames.slice();
  const out: F[] = [];
  for (let k = 0; k < max; k++) {
    const a = Math.floor((k * frames.length) / max), b = Math.floor(((k + 1) * frames.length) / max);
    let delay = 0;
    for (let i = a; i < b; i++) delay += frames[i].delay;
    out.push({ ...frames[a], delay: Math.min(LCD.MAX_DELAY, Math.round(delay / 2) * 2) });
  }
  return out;
}

// Saves run one after another, so two saves of the same animation can't both miss each other.
let saving: Promise<unknown> = Promise.resolve();

/** Saves an uploaded animation (or refreshes the same one) and returns its id. */
export function saveAnimation(a: { name: string; frames: readonly SavedFrame[]; repeat: number; dither: boolean; uploaded: boolean }): Promise<string> {
  const next = saving.then(() => saveNow(a));
  saving = next.catch(() => undefined);
  return next;
}

async function saveNow(a: { name: string; frames: readonly SavedFrame[]; repeat: number; dither: boolean; uploaded: boolean }): Promise<string> {
  await loadLibrary();
  const hash = framesHash(a.frames, a.repeat);
  const now = Date.now();
  const same = list.find((x) => x.hash === hash && x.dither === a.dither);
  if (same) {
    const next = { ...same, uploadedAt: a.uploaded ? now : same.uploadedAt };
    await tx([META], 'readwrite', (t) => { t.objectStore(META).put(next); });
    list = [next, ...list.filter((x) => x.id !== same.id)].sort(byRecent);
    emit();
    return same.id;
  }
  const id = `a${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const meta: SavedAnim = {
    id, name: a.name, created: now, uploadedAt: a.uploaded ? now : 0, frameCount: a.frames.length, repeat: a.repeat,
    dither: a.dither, hash, preview: a.frames.slice(0, PREVIEW_MAX).map((f) => ({ rgba: shrink(f.rgba), delay: f.delay })),
  };
  const frames = a.frames.map((f) => ({ rgba: new Uint8ClampedArray(f.rgba), delay: f.delay }));
  await tx([META, FRAMES], 'readwrite', (t) => { t.objectStore(META).put(meta); t.objectStore(FRAMES).put(frames, id); });
  list = [meta, ...list].sort(byRecent);
  emit();
  return id;
}

export async function loadFrames(id: string): Promise<SavedFrame[] | null> {
  return (await tx<SavedFrame[]>([FRAMES], 'readonly', (t) => t.objectStore(FRAMES).get(id))) ?? null;
}

export async function renameAnimation(id: string, name: string) {
  const cur = list.find((x) => x.id === id);
  const n = name.trim();
  if (!cur || !n || n === cur.name) return;
  const next = { ...cur, name: n };
  await tx([META], 'readwrite', (t) => { t.objectStore(META).put(next); });
  list = list.map((x) => (x.id === id ? next : x));
  emit();
}

export async function deleteAnimation(id: string) {
  await tx([META, FRAMES], 'readwrite', (t) => { t.objectStore(META).delete(id); t.objectStore(FRAMES).delete(id); });
  list = list.filter((x) => x.id !== id);
  if (onKeyboard === id) setOnKeyboard(null);
  else emit();
}

/** Marks which saved animation the keyboard shows now (only after a real upload, never in Demo mode). */
export function setOnKeyboard(id: string | null) {
  onKeyboard = id;
  if (id) localStorage.setItem(ON_KEYBOARD, id); else localStorage.removeItem(ON_KEYBOARD);
  emit();
}

/** Marks an entry as uploaded just now (it moves to the top). */
export async function touchUploaded(id: string) {
  const cur = list.find((x) => x.id === id);
  if (!cur) return;
  const next = { ...cur, uploadedAt: Date.now() };
  await tx([META], 'readwrite', (t) => { t.objectStore(META).put(next); });
  list = [next, ...list.filter((x) => x.id !== id)].sort(byRecent);
  emit();
}
