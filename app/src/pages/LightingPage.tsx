import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { KeyboardStage } from '../components/KeyboardStage.tsx';
import { ColorPicker } from '../components/ColorPicker.tsx';
import { Knob } from '../components/Knob.tsx';
import { Button, DirtyDot, PageHead, Panel, TextInput, Toggle } from '../components/ui.tsx';
import { Icon } from '../components/icons.tsx';
import { preload3D, setView3D, useView3D } from '../components/view3d.ts';
import { applyLighting } from '../lib/actions.ts';
import { hexToRgb, rgbToHex } from '../lib/color.ts';
import { useDevice } from '../lib/device.ts';
import { Cap, ONBOARD, defaultDirection, directionsFor, hits, renderOnboard } from '../lib/effects.ts';
import { editDoc, editLib, endGroup, isDirty, uid, useStore } from '../lib/store.ts';
import type { LightingSettings } from '../protocol/packets.ts';

const SWATCHES = ['#ff2b2b', '#ff7a00', '#ffd000', '#22d45f', '#00c8ff', '#2457ff', '#c13bff', '#ffffff'];

export function LightingPage() {
  const s = useStore((st) => st.doc.lighting);
  const lib = useStore((st) => st.lib);
  const { conn } = useDevice();
  const connected = conn.kind === 'connected';
  const effect = ONBOARD.find((e) => e.mode === s.mode) ?? ONBOARD[0];
  const caps = effect.caps;
  const dirty = isDirty(lib, 'lighting', s);
  const [presetName, setPresetName] = useState('');
  // The preview loops forever, so it gets a pause control; with reduced motion it starts paused on one frame.
  const [paused, setPaused] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const v3 = useView3D();

  const set = (patch: Partial<LightingSettings>, group?: string) =>
    editDoc((d) => ({ ...d, lighting: { ...d.lighting, ...patch } }), group);

  // Live apply: send shortly after the user stops changing things (never on page open).
  const userChanged = useRef(false);
  const key = JSON.stringify(s);
  useEffect(() => {
    if (!userChanged.current || !lib.liveApply || !connected || !dirty) return;
    const t = setTimeout(() => { void applyLighting(s, true); }, 260);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, lib.liveApply, connected]);
  const change = (patch: Partial<LightingSettings>, group?: string) => { userChanged.current = true; set(patch, group); };

  const dirOptions = directionsFor(caps);
  const presets = lib.presets.filter((p) => p.kind === 'lighting');

  const pick = (mode: number) => {
    const e = ONBOARD.find((x) => x.mode === mode);
    if (e) change({ mode: e.mode, direction: defaultDirection(e.caps) });
  };
  const onListKey = (ev: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[ev.key];
    const i = ONBOARD.findIndex((e) => e.mode === s.mode);
    let to = -1;
    if (step) to = (i + step + ONBOARD.length) % ONBOARD.length;
    else if (ev.key === 'Home') to = 0;
    else if (ev.key === 'End') to = ONBOARD.length - 1;
    if (to < 0) return;
    ev.preventDefault();
    pick(ONBOARD[to].mode);
    (ev.currentTarget.querySelector(`[data-mode="${ONBOARD[to].mode}"]`) as HTMLButtonElement | null)?.focus();
  };

  return (
    <div className="layout-2">
      <div className="col-main">
        <PageHead
          title="Lighting effects"
          lead="The keyboard runs these itself, so they keep going when this app is closed. The preview here is an approximation."
          actions={
            <>
              <DirtyDot dirty={dirty} />
              <Button tone="primary" onClick={() => applyLighting()} disabled={!connected} icon={<Icon name="send" size={16} />}>
                Send to keyboard
              </Button>
            </>
          }
        />
        <div className="stage">
          <KeyboardStage view3d={v3.on} animate={(t) => renderOnboard(s, t)} paused={paused} tool="none" onTap={(led) => hits.set(led, performance.now())} label={`Preview of ${effect.name}`} />
          <div className="stage-foot">
            <p className="stage-note">
              {v3.blocked ?? (effect.reactive
                ? (v3.on ? 'This effect reacts to key presses. Click keys above to see it; drag to tilt the view.' : 'This effect reacts to key presses. Type, or click keys above, to see it.')
                : (v3.on ? 'Preview of the effect, approximate. Drag to tilt the view.' : 'Preview of the effect, approximate.'))}
            </p>
            <div className="stage-actions">
              <Button tone="ghost" small onClick={() => setView3D(!v3.on)} onPointerEnter={preload3D} disabled={!!v3.blocked}>{v3.on ? 'Show flat' : 'Show in 3D'}</Button>
              <Button tone="ghost" small onClick={() => setPaused(!paused)} pressed={paused}>{paused ? 'Play preview' : 'Pause preview'}</Button>
            </div>
          </div>
        </div>

        <Panel title="Effect">
          {/* Drawn as the keyboard's little screen: one Tab stop, arrows move through the list and choose. */}
          <div className="lcd-list" role="radiogroup" aria-label="Effect" onKeyDown={onListKey}>
            {ONBOARD.map((e) => (
              <button
                key={e.mode}
                type="button"
                role="radio"
                aria-checked={e.mode === s.mode}
                tabIndex={e.mode === s.mode ? 0 : -1}
                data-mode={e.mode}
                className={`lcd-row${e.mode === s.mode ? ' is-on' : ''}`}
                onClick={() => pick(e.mode)}
              >
                <span>{e.name}</span>
                {e.reactive && <small>reacts to keys</small>}
              </button>
            ))}
          </div>
        </Panel>
      </div>

      <aside className="col-side">
        <Panel title="Controls">
          <div className="knobs">
            <Knob label="Brightness" value={s.brightness} onChange={(v) => change({ brightness: v }, 'light-bright')} onCommit={endGroup} disabled={!(caps & Cap.Bright)} />
            <Knob label="Speed" value={s.speed} onChange={(v) => change({ speed: v }, 'light-speed')} onCommit={endGroup} disabled={!(caps & Cap.Speed)} />
          </div>
          {dirOptions.length > 0 && (
            <div className="field">
              <span className="field-label" id="dir-label">Direction</span>
              <div className="keyrow" role="group" aria-labelledby="dir-label">
                {dirOptions.map((d) => (
                  <button
                    key={d.value}
                    type="button"
                    className={`keycap${s.direction === d.value ? ' is-on' : ''}`}
                    aria-pressed={s.direction === d.value}
                    aria-label={d.label}
                    title={d.label}
                    onClick={() => change({ direction: d.value })}
                  >
                    {d.arrow}
                  </button>
                ))}
              </div>
            </div>
          )}
          {dirOptions.length > 0 && <p className="hint">The arrows send the same values as the maker's app; Scrolling only runs up or down.</p>}
          <Toggle
            label="Rainbow"
            hint="Every key cycles through colors instead of one color."
            checked={s.rainbow}
            disabled={!(caps & Cap.Rainbow)}
            onChange={(v) => change({ rainbow: v })}
          />
          <Toggle
            label="Live apply"
            hint="Send each change to the keyboard as you make it."
            checked={lib.liveApply}
            onChange={(v) => editLib((l) => ({ ...l, liveApply: v }))}
          />
        </Panel>

        <Panel title="Color" className={!(caps & Cap.Color) || s.rainbow ? 'is-muted' : ''}>
          {!(caps & Cap.Color) && <p className="hint">{effect.name} has no color setting.</p>}
          <div className="swatches swatches-lg">
            {SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                className={`swatch${rgbToHex(s.color) === c ? ' is-on' : ''}`}
                style={{ background: c }}
                title={c}
                aria-label={`Color ${c}`}
                aria-pressed={rgbToHex(s.color) === c}
                onClick={() => change({ color: hexToRgb(c)!, rainbow: false })}
              />
            ))}
          </div>
          <ColorPicker value={rgbToHex(s.color)} onChange={(hex) => { const c = hexToRgb(hex); if (c) change({ color: c, rainbow: false }, 'light-color'); }} compact />
        </Panel>

        <Panel title="Presets">
          <div className="inline-form">
            <TextInput value={presetName} onChange={setPresetName} placeholder="Name this setup" maxLength={40} onEnter={() => save()} />
            <Button onClick={() => save()} disabled={!presetName.trim()}>Save</Button>
          </div>
          {presets.length === 0 && <p className="hint">Saved setups appear here.</p>}
          <ul className="preset-list">
            {presets.map((p) => (
              <li key={p.id}>
                <button type="button" className="preset" onClick={() => p.lighting && change(p.lighting)}>
                  <span className="preset-dot" style={{ background: p.lighting?.rainbow ? 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)' : rgbToHex(p.lighting!.color) }} />
                  <span>{p.name}</span>
                  <span className="preset-meta">{ONBOARD.find((e) => e.mode === p.lighting?.mode)?.name}</span>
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
    editLib((l) => ({ ...l, presets: [...l.presets, { id: uid(), name, kind: 'lighting', lighting: s }] }));
    setPresetName('');
  }
}
