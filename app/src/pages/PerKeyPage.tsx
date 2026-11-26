import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardStage } from '../components/KeyboardStage.tsx';
import { ColorPicker } from '../components/ColorPicker.tsx';
import { GradientEditor } from '../components/GradientEditor.tsx';
import { ThemePanel } from '../components/ThemePanel.tsx';
import { Button, DirtyDot, PageHead, Panel, Slider, TextInput, Toggle } from '../components/ui.tsx';
import { Icon } from '../components/icons.tsx';
import { preload3D, setView3D, useView3D } from '../components/view3d.ts';
import { applyPerKey, perKeyMap, readColors } from '../lib/actions.ts';
import { useDevice } from '../lib/device.ts';
import { sendPerKeyLive } from '../lib/liveSend.ts';
import { editDoc, editLib, editUi, endGroup, isDirty, pushRecent, uid, useStore } from '../lib/store.ts';
import type { Tool } from '../lib/store.ts';
import { useStream } from '../lib/useStream.ts';
import { ZONES } from '../lib/zones.ts';
import { KEYS } from '../protocol/layout.ts';

const ALL = KEYS.map((k) => k.led);
const TOOLS: { value: Tool; label: string; icon: string; key: string }[] = [
  { value: 'brush', label: 'Paint', icon: 'brush', key: 'b' },
  { value: 'select', label: 'Select', icon: 'select', key: 's' },
  { value: 'picker', label: 'Pick', icon: 'picker', key: 'i' },
  { value: 'erase', label: 'Erase', icon: 'erase', key: 'e' },
];

export function PerKeyPage() {
  const perKey = useStore((s) => s.doc.perKey);
  const ui = useStore((s) => s.ui);
  const lib = useStore((s) => s.lib);
  const { conn, busy } = useDevice();
  const connected = conn.kind === 'connected';
  const dirty = isDirty(lib, 'perKey', perKey);
  const stream = useStream();
  const stroke = useRef(0);
  const [presetName, setPresetName] = useState('');
  const colors = useMemo(() => perKeyMap(perKey.colors), [perKey.colors]);
  const targets = ui.selection.length ? ui.selection : ALL;
  const v3 = useView3D();

  // Live preview: push the edited colors to the keyboard as a stream frame (not stored). Offered only with Live apply
  // off; with it on, each change is stored on the keyboard anyway.
  useEffect(() => {
    // No throttle: the device queue already keeps only the newest frame, so the last edit always lands.
    stream.push(colors, perKey.brightness / 5);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colors, perKey.brightness, stream.on]);

  // Live apply (the same setting as on Effects): once a change made here settles, send it. Never on page open or on
  // connect; a paint stroke goes out when the button is released.
  const userChanged = useRef(false);
  const painting = useRef(false);
  const [strokes, setStrokes] = useState(0);
  const pkKey = JSON.stringify(perKey);
  useEffect(() => {
    if (!userChanged.current || !lib.liveApply || !connected || !dirty) return;
    const t = setTimeout(() => { void sendPerKeyLive(); }, painting.current ? 1500 : 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pkKey, lib.liveApply, strokes]);
  const setLive = (v: boolean) => {
    if (v && stream.on) stream.set(false);
    editLib((l) => ({ ...l, liveApply: v }));
  };

  const edit = (recipe: Parameters<typeof editDoc>[0], group?: string) => {
    userChanged.current = true;
    editDoc(recipe, group);
  };

  // Tool shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = TOOLS.find((x) => x.key === e.key.toLowerCase());
      if (t) editUi({ tool: t.value });
      if (e.key === 'Escape') editUi({ selection: [] });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const setColors = (patch: Record<string, string | null>, group?: string) =>
    edit((d) => {
      const next = { ...d.perKey.colors };
      for (const [k, v] of Object.entries(patch)) { if (v === null) delete next[k]; else next[k] = v; }
      return { ...d, perKey: { ...d.perKey, colors: next } };
    }, group);

  const paint = (leds: number[], erase: boolean) => {
    const patch: Record<string, string | null> = {};
    for (const l of leds) patch[l] = erase ? null : ui.color;
    painting.current = true;
    setColors(patch, `stroke-${stroke.current}`);
  };

  const select = (leds: number[], mode: 'replace' | 'add' | 'toggle') => {
    const cur = new Set(ui.selection);
    if (mode === 'replace') editUi({ selection: leds });
    else if (mode === 'add') { leds.forEach((l) => cur.add(l)); editUi({ selection: [...cur] }); }
    else { leds.forEach((l) => (cur.has(l) ? cur.delete(l) : cur.add(l))); editUi({ selection: [...cur] }); }
  };

  const fill = (hex: string | null) => {
    const patch: Record<string, string | null> = {};
    for (const l of targets) patch[l] = hex;
    setColors(patch);
    if (hex) pushRecent(hex);
  };

  const read = async () => {
    const c = await readColors();
    // What was read is already on the keyboard: no live send for it (it reads 255 back as 253, so it would drift).
    if (c) { userChanged.current = false; editDoc((d) => ({ ...d, perKey: { ...d.perKey, colors: c } })); }
  };

  const presets = lib.presets.filter((p) => p.kind === 'perkey');
  const keyCount = Object.keys(perKey.colors).length;

  return (
    <div className="layout-2">
      <div className="col-main">
        <PageHead
          title="Per-key colors"
          lead="Paint each key. Sent once, the keyboard keeps the colors without this app."
          actions={
            <>
              <DirtyDot dirty={dirty} />
              <Button onClick={read} disabled={!connected || !!busy} icon={<Icon name="read" size={16} />} title="Load the colors the keys show right now">
                Read from keyboard
              </Button>
              <Button tone="primary" onClick={() => applyPerKey()} disabled={!connected} icon={<Icon name="send" size={16} />}>
                Send to keyboard
              </Button>
            </>
          }
        />

        <div className="toolbar">
          <div className="segmented tools" role="radiogroup" aria-label="Tool">
            {TOOLS.map((t) => (
              <button key={t.value} type="button" role="radio" aria-checked={ui.tool === t.value} className={ui.tool === t.value ? 'is-on' : ''} onClick={() => editUi({ tool: t.value })} title={`${t.label} (${t.key.toUpperCase()})`}>
                <Icon name={t.icon} size={16} />
                <span className="seg-label">{t.label}</span>
              </button>
            ))}
          </div>
          <span className="toolbar-color" style={{ background: ui.color }} title={`Current color ${ui.color}`} />
          <span className="toolbar-info">{ui.selection.length ? `${ui.selection.length} selected` : 'Nothing selected'}. {keyCount} of 80 keys colored</span>
          <div className="toolbar-toggles">
            <Toggle label="Live apply" checked={lib.liveApply} onChange={setLive} />
            {!lib.liveApply && <Toggle label="Preview on keyboard" checked={stream.on} onChange={stream.set} disabled={!connected} />}
          </div>
        </div>

        <div className="stage">
          <KeyboardStage
            view3d={v3.on}
            colors={colors}
            tool={ui.tool}
            brushColor={ui.color}
            selection={ui.selection}
            onPaint={paint}
            onStrokeEnd={() => { stroke.current++; endGroup(); pushRecent(ui.color); painting.current = false; setStrokes((n) => n + 1); }}
            onPick={(led) => { editUi({ color: perKey.colors[led] ?? '#000000', tool: 'brush' }); }}
            onSelect={select}
            label="Per-key color editor"
          />
          {/* One line always, so the panels below never move when it changes. */}
          <div className="stage-foot">
            {v3.blocked ? (
              <p className="stage-note">{v3.blocked}</p>
            ) : v3.on ? (
              <p className="stage-note">The 3D view is a preview: drag to tilt it. Show flat to paint.</p>
            ) : stream.on ? (
              <p className="stage-note live"><span className="live-dot" /> Showing on the keyboard. Turn the preview off to go back to its saved lighting.</p>
            ) : (
              <p className="stage-note">Drag to paint. Arrow keys move between keys; Enter paints the focused one.</p>
            )}
            <div className="stage-actions">
              <Button tone="ghost" small onClick={() => setView3D(!v3.on)} onPointerEnter={preload3D} disabled={!!v3.blocked}>{v3.on ? 'Show flat' : 'Show in 3D'}</Button>
            </div>
          </div>
        </div>

        <ThemePanel
          current={perKey.colors}
          selection={ui.selection}
          brush={ui.color}
          onBrush={(hex) => editUi({ color: hex })}
          onApply={(c, group) => edit((d) => ({ ...d, perKey: { ...d.perKey, colors: c } }), group)}
        />

        <Panel title="Select">
          <div className="chip-row">
            {ZONES.map((z) => (
              <button key={z.id} type="button" className="chip" onClick={(e) => select(z.leds, e.shiftKey ? 'add' : 'replace')} title="Shift-click to add to the selection">
                {z.name}
              </button>
            ))}
            <button type="button" className="chip" onClick={() => select(ALL.filter((l) => !ui.selection.includes(l)), 'replace')}>Invert</button>
            <button type="button" className="chip" onClick={() => select([], 'replace')}>None</button>
          </div>
          <p className="hint">With the Select tool, drag a box over keys. Shift or Ctrl adds keys. Esc clears the selection.</p>
        </Panel>
      </div>

      <aside className="col-side">
        <Panel title="Color">
          <ColorPicker value={ui.color} onChange={(hex) => editUi({ color: hex })} />
          <div className="btn-row">
            <Button onClick={() => fill(ui.color)} icon={<Icon name="fill" size={16} />}>{ui.selection.length ? 'Fill selection' : 'Fill all keys'}</Button>
            <Button tone="ghost" onClick={() => fill(null)}>{ui.selection.length ? 'Clear selection' : 'Clear all'}</Button>
          </div>
        </Panel>
        <Panel title="Gradient">
          <GradientEditor color={ui.color} targets={targets} onApply={(c) => setColors(c)} />
        </Panel>
        <Panel title="Brightness">
          <Slider label="Per-key brightness" value={perKey.brightness} min={0} max={5} onChange={(v) => edit((d) => ({ ...d, perKey: { ...d.perKey, brightness: v } }), 'pk-bright')} />
        </Panel>
        <Panel title="Saved schemes">
          <div className="inline-form">
            <TextInput value={presetName} onChange={setPresetName} placeholder="Name this scheme" maxLength={40} onEnter={save} />
            <Button onClick={save} disabled={!presetName.trim()}>Save</Button>
          </div>
          <ul className="preset-list">
            {presets.map((p) => (
              <li key={p.id}>
                <button type="button" className="preset" onClick={() => p.perKey && edit((d) => ({ ...d, perKey: p.perKey! }))}>
                  <span className="preset-dots">
                    {Object.values(p.perKey?.colors ?? {}).slice(0, 5).map((c, i) => <span key={i} style={{ background: c }} />)}
                  </span>
                  <span>{p.name}</span>
                </button>
                <button type="button" className="link-btn danger" onClick={() => editLib((l) => ({ ...l, presets: l.presets.filter((x) => x.id !== p.id) }))}>Delete</button>
              </li>
            ))}
          </ul>
        </Panel>
      </aside>
    </div>
  );

  function save() {
    const name = presetName.trim();
    if (!name) return;
    editLib((l) => ({ ...l, presets: [...l.presets, { id: uid(), name, kind: 'perkey', perKey }] }));
    setPresetName('');
  }
}
