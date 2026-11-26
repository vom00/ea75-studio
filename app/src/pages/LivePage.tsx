import { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Keyboard } from '../components/Keyboard.tsx';
import { Button, Empty, PageHead, Panel, Select, Slider, Toggle } from '../components/ui.tsx';
import { Icon } from '../components/icons.tsx';
import { useDevice } from '../lib/device.ts';
import { LIVE_EFFECTS, renderLive } from '../lib/effects.ts';
import { FollowPanel } from '../components/FollowPanel.tsx';
import { checkIfUsed, useOpenRGB } from '../lib/openrgb.ts';
import { followFrame, startFollowing, useFollow } from '../lib/openrgbFollow.ts';
import { editDoc, editUi, uid, useStore } from '../lib/store.ts';
import type { LiveLayer } from '../lib/store.ts';
import { useStream } from '../lib/useStream.ts';
import { ZONES } from '../lib/zones.ts';
import type { RGB } from '../protocol/packets.ts';
import { KEYS } from '../protocol/layout.ts';

const ALL = KEYS.map((k) => k.led);
const DEFAULT_COLORS = ['#ff3d6e', '#ffb000', '#2ec5ff'];
const DARK = new Map<number, RGB>();

export function LivePage() {
  const calm = useReducedMotion(); // reduced motion: fades only, no movement or size change
  const live = useStore((s) => s.doc.live);
  const selection = useStore((s) => s.ui.selection);
  const { conn } = useDevice();
  const connected = conn.kind === 'connected';
  const orgb = useOpenRGB();
  const fs = useFollow((s) => s.settings);
  const followName = useFollow((s) => (s.reading && s.reading.key === s.settings.key ? s.reading.name : null));
  const following = fs.on && orgb.phase === 'connected' && !!fs.key;
  // While following, the keyboard shows the OpenRGB device instead of the layers. Until the first read arrives the
  // preview stays dark and nothing is streamed.
  const streamRender = (t: number) => (following ? followFrame(live.brightness) : renderLive(live.layers, t, live.brightness));
  const render = (t: number) => streamRender(t) ?? DARK;
  const stream = useStream({ render: streamRender, fps: live.fps });

  useEffect(() => { if (orgb.phase === 'idle') checkIfUsed(); }, []);
  useEffect(() => (following ? startFollowing(live.fps) : undefined), [following, live.fps]);

  const setLive = (patch: Partial<typeof live>, group?: string) => editDoc((d) => ({ ...d, live: { ...d.live, ...patch } }), group);
  const setLayer = (id: string, patch: Partial<LiveLayer>, group?: string) =>
    setLive({ layers: live.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }, group);

  const addLayer = () => {
    const leds = selection.length ? selection : ALL;
    setLive({ layers: [...live.layers, { id: uid(), name: `Layer ${live.layers.length + 1}`, leds, effect: 'rainbowWave', colors: DEFAULT_COLORS.slice(), speed: 3 }] });
  };
  const move = (i: number, d: number) => {
    const l = live.layers.slice();
    const j = i + d;
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    setLive({ layers: l });
  };

  return (
    <div className="layout-2">
      <div className="col-main">
        <PageHead
          title="Real-time lighting"
          lead="Effects computed here and sent to the keyboard many times a second. They run only while this page is open; the keyboard goes back to its saved lighting when you stop."
          actions={
            <Toggle
              label={stream.on ? 'Running on keyboard' : 'Run on keyboard'}
              checked={stream.on}
              onChange={stream.set}
              disabled={!connected || (following ? !followName : live.layers.length === 0)}
            />
          }
        />
        <div className="stage">
          <Keyboard
            animate={render}
            tool="select"
            selection={selection}
            onSelect={(leds, mode) => {
              const cur = new Set(selection);
              if (mode === 'replace') editUi({ selection: leds });
              else { leds.forEach((l) => (mode === 'toggle' && cur.has(l) ? cur.delete(l) : cur.add(l))); editUi({ selection: [...cur] }); }
            }}
            label={following ? 'Keyboard following an OpenRGB device' : 'Real-time lighting preview'}
          />
          {stream.on && (
            <p className="stage-note live">
              <span className="live-dot" /> {following && followName ? `Following ${followName}. ` : ''}Streaming to the keyboard at up to {live.fps} frames a second.
            </p>
          )}
        </div>
        <Panel title="Pick keys for a layer">
          <div className="chip-row">
            {ZONES.map((z) => (
              <button key={z.id} type="button" className="chip" onClick={(e) => editUi({ selection: e.shiftKey ? [...new Set([...selection, ...z.leds])] : z.leds })}>{z.name}</button>
            ))}
            <button type="button" className="chip" onClick={() => editUi({ selection: [] })}>None</button>
          </div>
          <p className="hint">Drag over keys to select them. Layers lower in the list draw on top.</p>
        </Panel>
      </div>

      <aside className="col-side">
        <FollowPanel />
        <Panel
          title="Layers"
          actions={<Button small onClick={addLayer} icon={<Icon name="plus" size={14} />}>{selection.length ? `Add (${selection.length} keys)` : 'Add (all keys)'}</Button>}
        >
          {following && <p className="hint">Paused while the keyboard follows OpenRGB.</p>}
          {live.layers.length === 0 && <Empty><span>Add a layer, choose an effect, and press <b>Run on keyboard</b>.</span></Empty>}
          <AnimatePresence initial={false}>
            {live.layers.map((l, i) => {
              const def = LIVE_EFFECTS.find((e) => e.id === l.effect)!;
              return (
                <motion.div key={l.id} className="layer" layout initial={{ opacity: 0, y: calm ? 0 : -6 }} animate={{ opacity: 1, y: 0 }} exit={calm ? { opacity: 0 } : { opacity: 0, height: 0, marginBottom: 0 }}>
                  <div className="layer-head">
                    <input className="input input-sm layer-name" value={l.name} aria-label="Layer name" onChange={(e) => setLayer(l.id, { name: e.target.value }, `ln-${l.id}`)} />
                    <span className="badge badge-muted">{l.leds.length} keys</span>
                  </div>
                  <Select
                    value={l.effect}
                    onChange={(v) => setLayer(l.id, { effect: v })}
                    options={LIVE_EFFECTS.map((e) => ({ value: e.id, label: e.name }))}
                  />
                  {def.colors > 0 && (
                    <div className="color-inputs">
                      {Array.from({ length: def.colors }, (_, ci) => (
                        <label key={ci} className="color-input" title={`Color ${ci + 1}`}>
                          <input
                            type="color"
                            value={l.colors[ci] ?? '#ffffff'}
                            onChange={(e) => {
                              const c = l.colors.slice();
                              c[ci] = e.target.value;
                              setLayer(l.id, { colors: c }, `lc-${l.id}-${ci}`);
                            }}
                          />
                        </label>
                      ))}
                    </div>
                  )}
                  {l.effect !== 'static' && l.effect !== 'off' && (
                    <Slider label="Speed" value={l.speed} min={0} max={5} onChange={(v) => setLayer(l.id, { speed: v }, `ls-${l.id}`)} />
                  )}
                  <div className="btn-row">
                    <Button small tone="ghost" disabled={!selection.length} onClick={() => setLayer(l.id, { leds: selection })}>Use selection</Button>
                    <Button small tone="ghost" onClick={() => editUi({ selection: l.leds })}>Show keys</Button>
                    <button type="button" className="icon-btn" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><Icon name="up" size={16} /></button>
                    <button type="button" className="icon-btn" aria-label="Move down" disabled={i === live.layers.length - 1} onClick={() => move(i, 1)}><Icon name="down" size={16} /></button>
                    <button type="button" className="icon-btn danger" aria-label="Delete layer" onClick={() => setLive({ layers: live.layers.filter((x) => x.id !== l.id) })}><Icon name="trash" size={16} /></button>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </Panel>
        <Panel title="Output">
          <Slider label="Brightness" value={live.brightness} min={0} max={100} format={(v) => `${v}%`} onChange={(v) => setLive({ brightness: v }, 'live-b')} />
          <Slider label="Frames per second" value={live.fps} min={5} max={20} onChange={(v) => setLive({ fps: v }, 'live-fps')} />
          <p className="hint">The keyboard takes about 70 ms per frame (measured on the EA75 Max), so it shows at most about 14 a second; extra frames are skipped.</p>
        </Panel>
      </aside>
    </div>
  );
}
