// Settings: show the keyboard's colours on the user's other RGB devices through OpenRGB, via the local bridge.
// Reads first; sends only on "Show keyboard colours"; "Give back" puts each device's own lighting back.
import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Panel } from './ui.tsx';
import { Icon } from './icons.tsx';
import { useDevice } from '../lib/device.ts';
import { useStore } from '../lib/store.ts';
import type { RGB } from '../protocol/packets.ts';
import { check, checkIfUsed, connect, disconnect, giveBack, keyboardColors, refresh, show, spread, toggleSelected, useOpenRGB } from '../lib/openrgb.ts';
import type { OrgbDevice } from '../lib/openrgb.ts';

const css = (c: RGB) => `rgb(${c.r} ${c.g} ${c.b})`;

function Strip({ colors }: { colors: RGB[] }) {
  const stops = colors.length === 1 ? [css(colors[0]), css(colors[0])] : colors.map((c, i) => `${css(c)} ${((i / (colors.length - 1)) * 100).toFixed(1)}%`);
  return <span className="orgb-strip" aria-hidden style={{ background: `linear-gradient(90deg, ${stops.join(', ')})` }} />;
}

export function OpenRGBPanel() {
  const o = useOpenRGB();
  const { conn } = useDevice();
  const demo = conn.kind === 'connected' && conn.demo;
  const active = useStore((s) => s.lib.active);
  const lighting = useStore((s) => s.doc.lighting);
  const perKey = useStore((s) => s.doc.perKey.colors);
  const [t] = useState(() => performance.now());
  const keyColors = useMemo(() => keyboardColors(active, lighting, perKey, t), [active, lighting, perKey, t]);

  useEffect(() => { if (o.phase === 'idle') checkIfUsed(); }, []);

  const usable = o.devices.filter((d) => !d.excluded && d.leds > 0);
  const chosen = usable.filter((d) => o.selected.includes(d.key));
  const plan = (ds: OrgbDevice[]) => ds.map((d) => ({ device: d, colors: spread(keyColors, d.leds) }));
  const changed = o.status?.changed ?? [];
  const busy = !!o.busy;

  return (
    <Panel
      title="OpenRGB"
      className="orgb-panel"
      actions={o.phase === 'connected' ? <Button small tone="ghost" onClick={() => void refresh()} disabled={busy}>Refresh list</Button> : undefined}
    >
      {o.phase === 'checking' && <p className="hint">Looking for the bridge…</p>}

      {(o.phase === 'idle' || o.phase === 'no-bridge') && (
        <>
          <p className="hint">
            Shows your keyboard's colours on your other RGB devices through OpenRGB. A web page cannot reach OpenRGB by itself,
            so this needs EA75 Studio's small bridge running on this computer.{o.phase === 'no-bridge' ? ' It is not running now.' : ''}
          </p>
          <p className="hint">Start it from the ea75-studio folder with <code>node bridge/server.ts</code>, then {o.phase === 'idle' ? 'look for it' : 'check again'}.</p>
          <div className="btn-row"><Button onClick={() => void check()} disabled={busy}>{o.phase === 'idle' ? 'Look for the bridge' : 'Check again'}</Button></div>
        </>
      )}

      {o.phase === 'ready' && (
        <>
          <p className="hint">
            The bridge is running. It connects to OpenRGB's SDK server on this computer (port {o.status?.openrgb.port ?? 6742}) and
            only reads the device list until you choose to show colours.
          </p>
          <div className="btn-row"><Button tone="primary" onClick={() => void connect()} disabled={busy}>Connect to OpenRGB</Button></div>
        </>
      )}

      {o.phase === 'connected' && (
        <>
          <ul className="orgb-list" aria-label="OpenRGB devices">
            {o.devices.length === 0 && <li className="hint">OpenRGB lists no devices.</li>}
            {o.devices.map((d) => {
              const off = !!d.excluded || d.leds === 0;
              const id = `orgb-${d.index}`;
              return (
                <li key={d.key} className={`orgb-row${off ? ' is-off' : ''}`}>
                  <input id={id} type="checkbox" checked={!off && o.selected.includes(d.key)} disabled={off || busy} onChange={(e) => toggleSelected(d.key, e.target.checked)} />
                  <label htmlFor={id}>
                    <b>{d.name}</b>
                    <small>{d.excluded ?? (d.leds === 0 ? `${d.type}, no LEDs to set` : `${d.type}, ${d.leds} LED${d.leds === 1 ? '' : 's'}, mode ${d.mode || 'unknown'}`)}</small>
                    {!off && d.repainted && !d.changed && <small className="orgb-warn">An effect in OpenRGB keeps repainting it, so it would paint over these colours.</small>}
                  </label>
                  {!off && <Strip colors={spread(keyColors, Math.min(d.leds, 48))} />}
                  {d.changed && <Badge tone="accent" title="Showing the keyboard's colours until you give it back">Changed</Badge>}
                </li>
              );
            })}
          </ul>
          <p className="hint">
            {active === 'perKey' ? 'Your per-key colours' : 'Your effect'}, spread left to right over each device's LEDs at full
            brightness{active === 'perKey' ? '' : '; a moving effect is sent as one still frame'}. Nothing is saved to the devices:
            Give back, or stopping the bridge, puts their own lighting back.
          </p>
          {chosen.some((d) => d.repainted && !d.changed) && (
            <p className="hint">
              Some of the ticked devices are being repainted by an effect in OpenRGB (its Effects plugin, for example). Stop that
              effect in OpenRGB first, or what you show here lasts only a moment.
            </p>
          )}
          {demo && <p className="hint">Demo mode sends nothing, here too. Leave Demo mode to show colours on your devices.</p>}
          <p className="hint">The other way round, the keyboard following one of these devices, is on the Real-time page under Follow OpenRGB.</p>
          <div className="btn-row">
            <Button tone="primary" icon={<Icon name="send" size={16} />} onClick={() => void show(plan(chosen))} disabled={busy || demo || chosen.length === 0}>
              Show keyboard colours
            </Button>
            <Button onClick={() => void giveBack()} disabled={busy || changed.length === 0}>Give back{changed.length ? ` (${changed.length})` : ''}</Button>
            <Button tone="ghost" onClick={() => void disconnect()} disabled={busy}>Disconnect</Button>
          </div>
        </>
      )}

      <div aria-live="polite" className="orgb-msg">
        {o.busy && <p className="hint">{o.busy}…</p>}
        {!o.busy && o.note && <p className="hint">{o.note}</p>}
        {!o.busy && (o.error || (o.phase === 'ready' && o.status?.error)) && <p className="hint err">{o.error ?? o.status?.error}</p>}
      </div>
      {(o.phase === 'ready' || o.phase === 'connected') && o.status && o.status.events.length > 0 && (
        <details className="orgb-log">
          <summary>What the bridge did</summary>
          <ol>{o.status.events.slice(-8).map((e, i) => <li key={`${e.at}-${i}`}>{new Date(e.at).toLocaleTimeString()} {e.text}</li>)}</ol>
        </details>
      )}
    </Panel>
  );
}
