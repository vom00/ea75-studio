import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Keyboard } from '../components/Keyboard.tsx';
import { ColorPicker } from '../components/ColorPicker.tsx';
import { Button, DirtyDot, PageHead, Panel, Segmented, Slider, TextInput, Toggle } from '../components/ui.tsx';
import { Icon } from '../components/icons.tsx';
import { applyLighting } from '../lib/actions.ts';
import { hexToRgb, rgbToHex } from '../lib/color.ts';
import { useDevice } from '../lib/device.ts';
import { Cap, ONBOARD, defaultDirection, directionsFor, hits, renderOnboard } from '../lib/effects.ts';
import { editDoc, editLib, isDirty, uid, useStore } from '../lib/store.ts';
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
          <Keyboard animate={(t) => renderOnboard(s, t)} paused={paused} tool="none" onTap={(led) => hits.set(led, performance.now())} label={`Preview of ${effect.name}`} />
          <div className="stage-foot">
            <p className="stage-note">{effect.reactive ? "This effect reacts to key presses. Type, or click keys above, to see it." : "Preview of the effect, approximate."}</p>
            <Button tone="ghost" small onClick={() => setPaused(!paused)} pressed={paused}>{paused ? "Play preview" : "Pause preview"}</Button>
          </div>
        </div>

        <Panel title="Effect">
          <div className="effect-grid" role="radiogroup" aria-label="Effect">
            {ONBOARD.map((e) => (
              <button
                key={e.mode}
                type="button"
                role="radio"
                aria-checked={e.mode === s.mode}
                className={`effect-card${e.mode === s.mode ? ' is-on' : ''}`}
                onClick={() => change({ mode: e.mode, direction: defaultDirection(e.caps) })}
              >
                {e.mode === s.mode && <motion.span layoutId="effect-on" className="effect-on" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                <span className="effect-swatch" data-mode={e.mode} />
                <span className="effect-name">{e.name}</span>
                {e.reactive && <span className="effect-tag">keys</span>}
              </button>
            ))}
          </div>
        </Panel>
      </div>

      <aside className="col-side">
        <Panel title="Controls">
          <Slider label="Brightness" value={s.brightness} min={0} max={5} onChange={(v) => change({ brightness: v }, 'light-bright')} disabled={!(caps & Cap.Bright)} />
          <Slider label="Speed" value={s.speed} min={0} max={5} onChange={(v) => change({ speed: v }, 'light-speed')} disabled={!(caps & Cap.Speed)} />
          {dirOptions.length > 0 && (
            <Segmented
              label="Direction"
              value={s.direction}
              onChange={(v) => change({ direction: v })}
              options={dirOptions.map((d) => ({ value: d.value, label: <span title={d.label}>{d.arrow}</span>, title: d.label }))}
            />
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
