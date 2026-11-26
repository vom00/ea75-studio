// App state: the editable document (with undo/redo), the user's library (presets, palettes, profiles), and UI state.
import { useSyncExternalStore } from 'react';
import type { KeyboardOptions, LightingSettings, Macro } from '../protocol/packets.ts';
import type { KeyAction } from '../protocol/keycodes.ts';
import type { GradientStop } from './color.ts';
import { device } from './device.ts';

export type LiveEffectId = 'static' | 'starlight' | 'flutter' | 'breathing' | 'fountain' | 'rainbowWave' | 'currents' | 'peak' | 'off';
export interface LiveLayer { id: string; name: string; leds: number[]; effect: LiveEffectId; colors: string[]; speed: number }
export interface LiveConfig { layers: LiveLayer[]; brightness: number; fps: number }

export type MusicMode = 'rhythm' | 'amplitude';
export type MusicScheme = 'gyr' | 'rainbow' | 'reverseRainbow' | 'gradient' | 'cycle' | 'solid';
export interface MusicConfig {
  mode: MusicMode;
  scheme: MusicScheme;
  solid: string;
  gradient: GradientStop[];
  background: 'off' | 'static' | 'breath';
  bgColor: string;
  bgBrightness: number; // 0-100
  sensitivity: number; // 0.25-4
  fps: number;
}

export interface Doc {
  version: 1;
  lighting: LightingSettings;
  perKey: { brightness: number; colors: Record<string, string> };
  keymap: { top: Record<string, KeyAction>; fn: Record<string, KeyAction> };
  macros: Macro[];
  options: KeyboardOptions;
  live: LiveConfig;
  music: MusicConfig;
}

export interface Preset { id: string; name: string; kind: 'lighting' | 'perkey'; lighting?: LightingSettings; perKey?: Doc['perKey'] }
export interface Palette { id: string; name: string; colors: string[] }
export interface Profile { id: string; name: string; doc: Doc; savedAt: number; active?: 'lighting' | 'perKey' }
export interface Library {
  presets: Preset[];
  palettes: Palette[];
  recent: string[];
  profiles: Profile[];
  /** JSON of what was last written to the keyboard, per section (to show unsent changes). */
  applied: Partial<Record<'lighting' | 'perKey' | 'keymapTop' | 'keymapFn' | 'macros' | 'options', string>>;
  /** Which lighting the keyboard was last told to run, so a live preview can hand back to it. */
  active: 'lighting' | 'perKey';
  liveApply: boolean;
}

export type Tab = 'lighting' | 'perkey' | 'live' | 'music' | 'screen' | 'keys' | 'macros' | 'settings' | 'profiles';
export type Tool = 'brush' | 'select' | 'picker' | 'erase';
export interface Ui {
  tab: Tab;
  color: string;
  tool: Tool;
  selection: number[]; // LED indices
  layer: 'top' | 'fn';
  keyFocus: number | null; // key index selected on the Keys page
}

export const defaultDoc = (): Doc => ({
  version: 1,
  // The keyboard's state when this app was first set up (official app's last setting, re-applied in Phase 3).
  lighting: { mode: 3, color: { r: 0x22, g: 0x2a, b: 0xfe }, rainbow: true, brightness: 5, speed: 5, direction: 0 },
  perKey: { brightness: 5, colors: {} },
  keymap: { top: {}, fn: {} },
  macros: [],
  options: { disableAltTab: false, disableAltF4: false, disableWin: false, fnSwitch: false, sleep: 1, response: 2 },
  live: { layers: [], brightness: 100, fps: 15 },
  music: {
    mode: 'rhythm', scheme: 'gyr', solid: '#38bdf8',
    gradient: [{ at: 0, color: '#22d3ee' }, { at: 1, color: '#f97316' }],
    background: 'off', bgColor: '#0b3b5c', bgBrightness: 20, sensitivity: 1, fps: 15,
  },
});

const defaultLibrary = (): Library => ({
  presets: [],
  palettes: [
    { id: 'p-warm', name: 'Warm', colors: ['#ff4d2e', '#ff8a1f', '#ffc53d', '#fff1c2'] },
    { id: 'p-sea', name: 'Sea', colors: ['#0ea5e9', '#22d3ee', '#2dd4bf', '#e0f2fe'] },
  ],
  recent: [],
  profiles: [],
  applied: {},
  active: 'lighting',
  liveApply: true,
});

const defaultUi = (): Ui => ({ tab: 'lighting', color: '#22d3ee', tool: 'brush', selection: [], layer: 'top', keyFocus: null });

const DOC_SECTIONS = ['lighting', 'perKey', 'keymap', 'options', 'live', 'music'] as const;
/** A document saved by an older version may lack fields added since: fill them in, one level into each section too. */
function completeDoc(d: Partial<Doc>): Doc {
  const def = defaultDoc();
  const out: Doc = { ...def, ...d, version: 1 };
  for (const k of DOC_SECTIONS) {
    const v = d[k] as unknown;
    if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(out, { [k]: { ...def[k], ...v } });
  }
  return out;
}

// ------------------------------------------------------------------ persistence

const KEY = { doc: 'ea75.doc.v1', lib: 'ea75.lib.v1', ui: 'ea75.ui.v1' };
function load<T>(key: string, fallback: () => T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback(), ...JSON.parse(raw) } : fallback();
  } catch {
    return fallback();
  }
}

// ------------------------------------------------------------------ store

type Listener = () => void;
interface State { doc: Doc; lib: Library; ui: Ui; past: Doc[]; future: Doc[] }

const HISTORY_LIMIT = 200;
let state: State = {
  doc: typeof localStorage === 'undefined' ? defaultDoc() : completeDoc(load(KEY.doc, defaultDoc)),
  lib: typeof localStorage === 'undefined' ? defaultLibrary() : load(KEY.lib, defaultLibrary),
  ui: typeof localStorage === 'undefined' ? defaultUi() : { ...load(KEY.ui, defaultUi), selection: [] },
  past: [],
  future: [],
};
const listeners = new Set<Listener>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let coalesce: { key: string; at: number } | null = null;

function emit() {
  listeners.forEach((l) => l());
  if (typeof localStorage === 'undefined') return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(KEY.doc, JSON.stringify(state.doc));
      localStorage.setItem(KEY.lib, JSON.stringify(state.lib));
      const { selection: _s, ...ui } = state.ui;
      localStorage.setItem(KEY.ui, JSON.stringify(ui));
      saveFailed = false;
    } catch (e) {
      // Usually the browser's storage is full. Say so once, not on every edit.
      if (!saveFailed) device.log('warn', `Your changes could not be saved in this browser (${(e as Error).message}). Export a backup, or delete some profiles.`);
      saveFailed = true;
    }
  }, 250);
}
let saveFailed = false;

export const getState = () => state;
export const subscribe = (l: Listener) => { listeners.add(l); return () => listeners.delete(l); };

/**
 * Changes the document. Undoable. Calls sharing a `group` within 800 ms (a slider drag, a paint stroke) become one
 * undo step.
 */
export function editDoc(recipe: (d: Doc) => Doc, group?: string) {
  const next = recipe(state.doc);
  if (next === state.doc) return;
  const now = Date.now();
  const merge = group && coalesce && coalesce.key === group && now - coalesce.at < 800;
  coalesce = group ? { key: group, at: now } : null;
  state = {
    ...state,
    doc: next,
    past: merge ? state.past : [...state.past, state.doc].slice(-HISTORY_LIMIT),
    future: [],
  };
  emit();
}

export function endGroup() { coalesce = null; }

export function undo() {
  const prev = state.past[state.past.length - 1];
  if (!prev) return;
  state = { ...state, doc: prev, past: state.past.slice(0, -1), future: [state.doc, ...state.future] };
  coalesce = null;
  emit();
}

export function redo() {
  const next = state.future[0];
  if (!next) return;
  state = { ...state, doc: next, past: [...state.past, state.doc], future: state.future.slice(1) };
  coalesce = null;
  emit();
}

export function replaceDoc(doc: Doc) {
  editDoc(() => completeDoc(doc));
}

export function editLib(recipe: (l: Library) => Library) {
  state = { ...state, lib: recipe(state.lib) };
  emit();
}

export function editUi(patch: Partial<Ui> | ((u: Ui) => Partial<Ui>)) {
  const p = typeof patch === 'function' ? patch(state.ui) : patch;
  state = { ...state, ui: { ...state.ui, ...p } };
  emit();
}

export function pushRecent(hex: string) {
  const h = hex.toLowerCase();
  editLib((l) => ({ ...l, recent: [h, ...l.recent.filter((c) => c !== h)].slice(0, 16) }));
}

/** JSON with object keys sorted, so the same content always gives the same text (key order is not a change). */
export const stableJson = (value: unknown): string =>
  JSON.stringify(value, (_k, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
    : v));

export function markApplied(section: keyof Library['applied'], value: unknown) {
  editLib((l) => ({
    ...l,
    applied: { ...l.applied, [section]: stableJson(value) },
    active: section === 'lighting' || section === 'perKey' ? section : l.active,
  }));
}

/** True when the section differs from what was last written to the keyboard. */
export const isDirty = (lib: Library, section: keyof Library['applied'], value: unknown) => lib.applied[section] !== stableJson(value);

export function useStore<T>(select: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => select(state), () => select(state));
}

export const uid = () => Math.random().toString(36).slice(2, 10);

/** Export everything a user would want to keep, as one JSON file. */
export function exportAll(): string {
  const { doc, lib } = state;
  return JSON.stringify({ app: 'ea75-studio', version: 1, exportedAt: new Date().toISOString(), doc, library: { presets: lib.presets, palettes: lib.palettes, profiles: lib.profiles } }, null, 2);
}

export function importAll(json: string): string {
  const data = JSON.parse(json);
  if (data?.app !== 'ea75-studio') throw new Error('Not an EA75 Studio file');
  if (data.doc) replaceDoc(data.doc as Doc);
  if (data.library) {
    editLib((l) => ({
      ...l,
      presets: mergeById(l.presets, data.library.presets ?? []),
      palettes: mergeById(l.palettes, data.library.palettes ?? []),
      profiles: mergeById(l.profiles, data.library.profiles ?? []),
    }));
  }
  return 'Imported settings, presets, palettes and profiles.';
}

function mergeById<T extends { id: string }>(a: T[], b: T[]): T[] {
  const m = new Map(a.map((x) => [x.id, x]));
  for (const x of b) m.set(x.id, x);
  return [...m.values()];
}
