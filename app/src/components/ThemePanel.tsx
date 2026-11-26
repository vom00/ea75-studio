// Theme and Match screen, on the Per-key page: lay a family of close shades, or the colours of the animation in the
// Screen editor, over the keys so that no two touching keys match. This only edits the drawing; sending stays with
// the page's Send button and its one-time ask.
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

// Kept for the session, so a trip to the Screen page (to load a GIF) doesn't lose them.
let remembered: Settings = { source: 'theme', themeId: 'blue', variety: 60, floor: 35, layout: 'mixed', seed: 1, lock: false };
let rememberedMatch: Match | null = null;

const SHADES = 12;
/** Fewest colours that can cover the board with no two touching keys alike. */
const MIN_COLORS = 4;
const MAX_MATCH = 20;

const strip = (shades: readonly string[]) => {
  const n = shades.length;
  return `linear-gradient(90deg, ${shades.map((c, i) => `${c} ${((i / n) * 100).toFixed(1)}% ${(((i + 1) / n) * 100).toFixed(1)}%`).join(', ')})`;
};

export function ThemePanel(p: {
  /** The per-key colours as they stand (not the preview). */
  current: Readonly<Record<string, string>>;
  selection: readonly number[];
  /** The picker's colour: new custom themes start from it, and it edits the chosen matched colour. */
  brush: string;
  onBrush: (hex: string) => void;
  onPreview: (colors: Record<string, string> | null) => void;
  onApply: (colors: Record<string, string>) => void;
}) {
  const [s, setS] = useState(remembered);
  const [saved, setSaved] = useState<SavedThemes>(loadThemes);
  const [match, setMatchState] = useState(rememberedMatch);
  const [active, setActive] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [status, setStatus] = useState('');
  const scr = useScreen();
  const framesNow = framesKey(scr.frames);

  useEffect(() => { remembered = s; }, [s]);

  const set = (patch: Partial<Settings>) => {
    setS((cur) => ({ ...cur, ...patch }));
    setActive(true);
    setStatus('');
  };
  const setMatch = (m: Match | null) => {
    rememberedMatch = m;
    setMatchState(m);
    setActive(true);
    setStatus('');
  };
  const store = (next: SavedThemes) => { saveThemes(next); setSaved(next); };

  const themes = useMemo(() => [...THEME_PRESETS, ...saved.custom], [saved.custom]);
  const spec = themes.find((t) => t.id === s.themeId) ?? THEME_PRESETS[2];
  const strips = useMemo(() => new Map(themes.map((t) => [t.id, strip(themeShades(t, 0.6, 0.35, 10))])), [themes]);

  const shades = useMemo(() => {
    if (s.source === 'theme') return themeShades(spec, s.variety / 100, s.floor / 100, SHADES);
    return [...new Set((match?.colors ?? []).map((c) => withFloor(c, s.floor / 100)))];
  }, [s.source, spec, s.variety, s.floor, match]);

  const sel = useMemo(() => new Set(p.selection), [p.selection]);
  const painted = useMemo(() => (s.lock ? handPainted(p.current, saved.lastApplied) : {}), [s.lock, p.current, saved.lastApplied]);

  // The theme laid over the keys: kept keys (hand-painted, or outside the selection) stay as they are.
  const result = useMemo(() => {
    if (shades.length < MIN_COLORS) return null;
    const keep: Record<string, string> = { ...painted };
    if (sel.size) for (const [k, v] of Object.entries(p.current)) if (!sel.has(Number(k))) keep[k] = v;
    const laid = layOut(shades, s.layout, s.seed, keep);
    const colors: Record<string, string> = {};
    for (const k of KEYS) {
      const led = String(k.led);
      if (keep[led]) colors[led] = keep[led];
      else if (!sel.size || sel.has(k.led)) colors[led] = laid[led];
    }
    return { colors, keep };
  }, [shades, s.layout, s.seed, painted, sel, p.current]);

  const { onPreview } = p;
  useEffect(() => { onPreview(active && result ? result.colors : null); }, [active, result, onPreview]);
  useEffect(() => () => onPreview(null), [onPreview]);

  // While a matched colour is chosen, the picker edits it.
  useEffect(() => {
    if (editing === null || !match || match.colors[editing] === undefined || match.colors[editing] === p.brush) return;
    const colors = match.colors.slice();
    colors[editing] = p.brush;
    setMatch({ ...match, colors });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.brush]);

  const apply = () => {
    if (!result) return;
    p.onApply(result.colors);
    const byTheme: Record<string, string> = {};
    for (const [k, v] of Object.entries(result.colors)) if (!(k in result.keep)) byTheme[k] = v;
    store({ ...saved, lastApplied: { ...(saved.lastApplied ?? {}), ...byTheme } });
    setActive(false);
    setEditing(null);
    const n = Object.keys(byTheme).length;
    setStatus(`Theme on ${n} ${n === 1 ? 'key' : 'keys'}. Ctrl+Z takes it back; Send to keyboard keeps it.`);
  };

  const discard = () => { setActive(false); setEditing(null); setStatus(''); };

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
    if (s.themeId === id) setS((cur) => ({ ...cur, themeId: 'blue' }));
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
            name="Colours from"
            value={s.source}
            options={[{ value: 'theme', label: 'Shades of a colour' }, { value: 'match', label: 'Match screen' }]}
            onChange={(v) => set({ source: v })}
          />
        </div>
      </header>
      <p className="hint">
        Single Off takes one colour only, so a theme goes out as per-key colours: every key keeps its own shade and stays lit when pressed.
      </p>

      {s.source === 'theme' ? (
        <div className="stack">
          <div className="theme-list" role="group" aria-label="Themes">
            {themes.map((t) => {
              const on = t.id === spec.id;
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
            <TextInput value={name} onChange={setName} placeholder="Name a theme built on the picker's colour" maxLength={24} onEnter={saveCustom} />
            <Button onClick={saveCustom} disabled={!name.trim()}>Save theme</Button>
          </div>
        </div>
      ) : scr.frames.length === 0 ? (
        <div className="empty">
          <span>Load a GIF or picture on the Screen page, then its colours can go on the keys.</span>
          <Button small onClick={() => editUi({ tab: 'screen' })} icon={<Icon name="screen" size={16} />}>Open Screen</Button>
        </div>
      ) : !match ? (
        <div className="btn-row">
          <Button onClick={runMatch} icon={<Icon name="image" size={16} />}>Take colours from the screen</Button>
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
            <p className="hint">That animation is near-black or near-white throughout, so it had no colours to take.</p>
          ) : (
            <div
              className="swatches swatches-lg match-swatches"
              role="group"
              aria-label="Matched colours"
              onKeyDown={(e) => { if (e.key === 'Escape') setEditing(null); }}
            >
              {match.colors.map((c, i) => (
                <button
                  key={i}
                  type="button"
                  className={`swatch${editing === i ? ' is-on' : ''}`}
                  style={{ background: c }}
                  aria-pressed={editing === i}
                  aria-label={`Matched colour ${c}`}
                  title={`${c}. Click, then change it with the picker. Delete removes it.`}
                  onClick={() => editSwatch(i)}
                  onKeyDown={(e) => { if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeSwatch(i); } }}
                />
              ))}
              {match.colors.length < MAX_MATCH && (
                <button type="button" className="swatch swatch-add" aria-label="Add the picker's colour" title="Add the picker's colour" onClick={addSwatch}>
                  <Icon name="plus" size={14} />
                </button>
              )}
            </div>
          )}
          <p className="hint">
            {editing !== null ? 'The picker now changes the outlined colour. Click it again or press Esc to stop.' : 'Click a colour to change it with the picker; Delete removes it.'}
          </p>
        </div>
      )}

      <div className="theme-shades" role="img" aria-label={`${shades.length} colours in use`}>
        {shades.map((c) => <span key={c} style={{ background: c }} />)}
      </div>

      <div className="theme-controls">
        <Segmented label="Layout" value={s.layout} options={THEME_LAYOUTS} onChange={(v) => set({ layout: v })} />
        {s.source === 'theme' && (
          <Slider label="Variety" value={s.variety} min={0} max={100} format={(v) => `${v}%`} onChange={(v) => set({ variety: v })} />
        )}
        <Slider label="Brightness floor" value={s.floor} min={0} max={80} format={(v) => `${v}%`} onChange={(v) => set({ floor: v })} />
        <Toggle
          label="Keep keys I painted"
          checked={s.lock}
          onChange={(v) => set({ lock: v })}
          hint={s.lock ? `${keptCount} painted ${keptCount === 1 ? 'key stays' : 'keys stay'} as ${keptCount === 1 ? 'it is' : 'they are'}. ${scope}` : scope}
        />
      </div>

      <div className="btn-row theme-actions">
        <Button onClick={() => set({ seed: s.seed + 1 })} disabled={!result} icon={<Icon name="shuffle" size={16} />}>Shuffle</Button>
        <Button tone="ghost" onClick={discard} disabled={!active}>Discard preview</Button>
        <Button tone="primary" onClick={apply} disabled={!result}>Apply to keys</Button>
      </div>
      <p className="hint theme-status" role="status">
        {status || (result ? '' : s.source === 'match' && match ? `Needs at least ${MIN_COLORS} colours.` : '')}
      </p>
    </section>
  );
}
