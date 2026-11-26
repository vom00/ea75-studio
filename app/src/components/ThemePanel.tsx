// Theme and Match screen, on the Per-key page: lay a family of close shades, or the colors of the animation in the
// Screen editor, over the keys so that no two touching keys match. Every choice here goes straight onto the keys (one
// undo step each); the page then sends them, live or with its Send button.
import { useEffect, useMemo, useState } from 'react';
import { Button, Segmented, Slider, TextInput, Toggle } from './ui.tsx';
import { Icon } from './icons.tsx';
import { THEME_LAYOUTS, THEME_PRESETS, handPainted, layOut, loadThemes, saveThemes, themeFromColor, themeShades, withFloor } from '../lib/theme.ts';
import type { SavedThemes, ThemeLayout } from '../lib/theme.ts';
import { byHue, framesKey, matchColors } from '../lib/matchScreen.ts';
import { useScreen } from '../lib/lcd.ts';
import { editUi, uid } from '../lib/store.ts';
import { KEYS } from '../protocol/layout.ts';

type Source = 'theme' | 'match';
interface Settings { source: Source; themeId: string; variety: number; floor: number; layout: ThemeLayout; seed: number; lock: boolean }
interface Match { key: string; colors: string[] }

// Kept for the session, so a trip to the Screen page (to load a GIF) doesn't lose them. No theme is chosen until one
// is clicked, so nothing shows as applied that wasn't.
let remembered: Settings = { source: 'theme', themeId: '', variety: 60, floor: 35, layout: 'mixed', seed: 1, lock: false };
let rememberedMatch: Match | null = null;

const SHADES = 12;
/** Fewest colors that can cover the board with no two touching keys alike. */
const MIN_COLORS = 4;
const MAX_MATCH = 20;

const strip = (shades: readonly string[]) => {
  const n = shades.length;
  return `linear-gradient(90deg, ${shades.map((c, i) => `${c} ${((i / n) * 100).toFixed(1)}% ${(((i + 1) / n) * 100).toFixed(1)}%`).join(', ')})`;
};

export function ThemePanel(p: {
  /** The per-key colors as they stand (not the preview). */
  current: Readonly<Record<string, string>>;
  selection: readonly number[];
  /** The picker's color: new custom themes start from it, and it edits the chosen matched color. */
  brush: string;
  onBrush: (hex: string) => void;
  /** Puts colors on the keys. Calls sharing a `group` (a slider drag) make one undo step. */
  onApply: (colors: Record<string, string>, group?: string) => void;
}) {
  const [s, setS] = useState(remembered);
  const [saved, setSaved] = useState<SavedThemes>(loadThemes);
  const [match, setMatchState] = useState(rememberedMatch);
  const [editing, setEditing] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [status, setStatus] = useState('');
  const scr = useScreen();
  const framesNow = framesKey(scr.frames);

  const store = (next: SavedThemes) => { saveThemes(next); setSaved(next); };

  const themes = useMemo(() => [...THEME_PRESETS, ...saved.custom], [saved.custom]);
  const themeOf = (st: Settings) => themes.find((t) => t.id === st.themeId) ?? null;
  const strips = useMemo(() => new Map(themes.map((t) => [t.id, strip(themeShades(t, 0.6, 0.35, 10))])), [themes]);

  const shadesFor = (st: Settings, m: Match | null): string[] => {
    if (st.source === 'match') return [...new Set((m?.colors ?? []).map((c) => withFloor(c, st.floor / 100)))];
    const t = themeOf(st);
    return t ? themeShades(t, st.variety / 100, st.floor / 100, SHADES) : [];
  };
  const shades = shadesFor(s, match);
  const canApply = shades.length >= MIN_COLORS;

  const sel = useMemo(() => new Set(p.selection), [p.selection]);
  const painted = useMemo(() => (s.lock ? handPainted(p.current, saved.lastApplied) : {}), [s.lock, p.current, saved.lastApplied]);

  /** Lays the theme for `st` over the keys and applies it. Kept keys (hand-painted, or outside the selection) stay. */
  const applyWith = (st: Settings, m: Match | null, group?: string) => {
    const sh = shadesFor(st, m);
    if (sh.length < MIN_COLORS) {
      setStatus(st.source === 'match' && m ? `Needs at least ${MIN_COLORS} colors.` : '');
      return;
    }
    const keep: Record<string, string> = st.lock ? handPainted(p.current, saved.lastApplied) : {};
    if (sel.size) for (const [k, v] of Object.entries(p.current)) if (!sel.has(Number(k))) keep[k] = v;
    const laid = layOut(sh, st.layout, st.seed, keep);
    const colors: Record<string, string> = {};
    const byTheme: Record<string, string> = {};
    for (const k of KEYS) {
      const led = String(k.led);
      if (keep[led]) colors[led] = keep[led];
      else if (!sel.size || sel.has(k.led)) colors[led] = byTheme[led] = laid[led];
    }
    p.onApply(colors, group);
    store({ ...saved, lastApplied: { ...(saved.lastApplied ?? {}), ...byTheme } });
    const n = Object.keys(byTheme).length;
    const what = st.source === 'match' ? 'Screen colors' : themeOf(st)?.name ?? 'Theme';
    setStatus(`${what} on ${n} ${n === 1 ? 'key' : 'keys'}. Ctrl+Z takes it back.`);
  };

  /** Changes a setting without touching the keys. */
  const remember = (patch: Partial<Settings>) => {
    const next = { ...s, ...patch };
    remembered = next;
    setS(next);
    return next;
  };
  /** Changes a setting and puts the result on the keys. */
  const set = (patch: Partial<Settings>, group?: string) => applyWith(remember(patch), match, group);
  const setMatch = (m: Match | null, group?: string) => {
    rememberedMatch = m;
    setMatchState(m);
    applyWith(s, m, group);
  };

  // While a matched color is chosen, the picker edits it.
  useEffect(() => {
    if (editing === null || !match || match.colors[editing] === undefined || match.colors[editing] === p.brush) return;
    const colors = match.colors.slice();
    colors[editing] = p.brush;
    setMatch({ ...match, colors }, 'theme-match-edit');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.brush]);

  const saveCustom = () => {
    const n = name.trim();
    if (!n) return;
    const t = themeFromColor(p.brush, n, `c-${uid()}`);
    store({ ...saved, custom: [...saved.custom, t] });
    setName('');
    set({ source: 'theme', themeId: t.id });
  };
  const removeCustom = (id: string) => {
    store({ ...saved, custom: saved.custom.filter((t) => t.id !== id) });
    if (s.themeId === id) remember({ themeId: '' });
  };

  const runMatch = () => {
    const colors = byHue(matchColors(scr.frames, { count: 16 }));
    setEditing(null);
    setMatch({ key: framesNow, colors });
  };
  const editSwatch = (i: number) => {
    if (editing === i) { setEditing(null); return; }
    setEditing(i);
    p.onBrush(match!.colors[i]);
  };
  const removeSwatch = (i: number) => {
    if (!match) return;
    setEditing(null);
    setMatch({ ...match, colors: match.colors.filter((_, j) => j !== i) });
  };
  const addSwatch = () => {
    if (!match || match.colors.length >= MAX_MATCH) return;
    setMatch({ ...match, colors: [...match.colors, p.brush] });
    setEditing(match.colors.length);
  };

  const keptCount = Object.keys(painted).length;
  const scope = sel.size ? `Only the ${sel.size} selected ${sel.size === 1 ? 'key changes' : 'keys change'}.` : 'The theme covers every key.';

  return (
    <section className="panel theme-panel" aria-labelledby="theme-title">
      <header className="panel-head">
        <h2 id="theme-title">Theme</h2>
        <div className="panel-actions">
          <Segmented
            name="Colors from"
            value={s.source}
            options={[{ value: 'theme', label: 'Shades of a color' }, { value: 'match', label: 'Match screen' }]}
            onChange={(v) => set({ source: v })}
          />
        </div>
      </header>
      <p className="hint">
        Single Off takes one color only, so a theme goes out as per-key colors: every key keeps its own shade and stays lit when pressed.
      </p>

      {s.source === 'theme' ? (
        <div className="stack">
          <div className="theme-list" role="group" aria-label="Themes">
            {themes.map((t) => {
              const on = t.id === s.themeId;
              return (
                <span key={t.id} className="theme-item">
                  <button type="button" className={`theme-chip${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => set({ themeId: t.id })}>
                    <span className="theme-strip" style={{ background: strips.get(t.id) }} />
                    <span className="theme-name">{t.name}</span>
                  </button>
                  {t.custom && (
                    <button type="button" className="theme-del" aria-label={`Delete theme ${t.name}`} title="Delete this theme" onClick={() => removeCustom(t.id)}>
                      <Icon name="close" size={14} />
                    </button>
                  )}
                </span>
              );
            })}
          </div>
          <div className="inline-form">
            <TextInput value={name} onChange={setName} placeholder="Name a theme built on the picker's color" maxLength={24} onEnter={saveCustom} />
            <Button onClick={saveCustom} disabled={!name.trim()}>Save theme</Button>
          </div>
        </div>
      ) : scr.frames.length === 0 ? (
        <div className="empty">
          <span>Load a GIF or picture on the Screen page, then its colors can go on the keys.</span>
          <Button small onClick={() => editUi({ tab: 'screen' })} icon={<Icon name="screen" size={16} />}>Open Screen</Button>
        </div>
      ) : !match ? (
        <div className="btn-row">
          <Button onClick={runMatch} icon={<Icon name="image" size={16} />}>Take colors from the screen</Button>
          <span className="hint">{scr.frames.length} {scr.frames.length === 1 ? 'frame' : 'frames'} in the Screen editor.</span>
        </div>
      ) : (
        <div className="stack">
          {match.key !== framesNow && (
            <div className="theme-offer">
              <span>The Screen editor holds a different animation now.</span>
              <Button small onClick={runMatch}>Match it</Button>
            </div>
          )}
          {match.colors.length === 0 ? (
            <p className="hint">That animation is near-black or near-white throughout, so it had no colors to take.</p>
          ) : (
            <div
              className="swatches swatches-lg match-swatches"
              role="group"
              aria-label="Matched colors"
              onKeyDown={(e) => { if (e.key === 'Escape') setEditing(null); }}
            >
              {match.colors.map((c, i) => (
                <button
                  key={i}
                  type="button"
                  className={`swatch${editing === i ? ' is-on' : ''}`}
                  style={{ background: c }}
                  aria-pressed={editing === i}
                  aria-label={`Matched color ${c}`}
                  title={`${c}. Click, then change it with the picker. Delete removes it.`}
                  onClick={() => editSwatch(i)}
                  onKeyDown={(e) => { if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSwatch(i); } }}
                />
              ))}
              {match.colors.length < MAX_MATCH && (
                <button type="button" className="swatch swatch-add" aria-label="Add the picker's color" title="Add the picker's color" onClick={addSwatch}>
                  <Icon name="plus" size={14} />
                </button>
              )}
            </div>
          )}
          <p className="hint">
            {editing !== null ? 'The picker now changes the outlined color. Click it again or press Esc to stop.' : 'Click a color to change it with the picker; Delete removes it.'}
          </p>
        </div>
      )}

      {shades.length > 0 && (
        <div className="theme-shades" role="img" aria-label={`${shades.length} colors in use`}>
          {shades.map((c) => <span key={c} style={{ background: c }} />)}
        </div>
      )}

      <div className="theme-controls">
        <Segmented label="Layout" value={s.layout} options={THEME_LAYOUTS} onChange={(v) => set({ layout: v })} />
        {s.source === 'theme' && (
          <Slider label="Variety" value={s.variety} min={0} max={100} format={(v) => `${v}%`} onChange={(v) => set({ variety: v }, 'theme-variety')} />
        )}
        <Slider label="Brightness floor" value={s.floor} min={0} max={80} format={(v) => `${v}%`} onChange={(v) => set({ floor: v }, 'theme-floor')} />
        <Toggle
          label="Keep keys I painted"
          checked={s.lock}
          onChange={(v) => remember({ lock: v })}
          hint={s.lock ? `${keptCount} painted ${keptCount === 1 ? 'key stays' : 'keys stay'} as ${keptCount === 1 ? 'it is' : 'they are'}. ${scope}` : scope}
        />
      </div>

      <div className="btn-row theme-actions">
        <Button onClick={() => set({ seed: s.seed + 1 })} disabled={!canApply} icon={<Icon name="shuffle" size={16} />}>Shuffle</Button>
      </div>
      <p className="hint theme-status" role="status">
        {status ||
          (s.source === 'theme' && !s.themeId
            ? 'Click a theme to put it on the keys.'
            : !canApply && s.source === 'match' && match
              ? `Needs at least ${MIN_COLORS} colors.`
              : '')}
      </p>
    </section>
  );
}
