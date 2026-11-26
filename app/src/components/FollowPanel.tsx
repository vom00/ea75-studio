// Real-time page: the keyboard takes its colours from one OpenRGB device, so it joins the lighting OpenRGB already runs.
// The bridge only reads that device; the page streams to the keyboard on its usual path while "Run on keyboard" is on.
import { useEffect } from 'react';
import { Button, Panel, Segmented, Select, Toggle } from './ui.tsx';
import { check, connect, useOpenRGB } from '../lib/openrgb.ts';
import { setFollow, useFollow } from '../lib/openrgbFollow.ts';
import type { FollowMapping } from '../lib/openrgbFollow.ts';

export function FollowPanel() {
  const o = useOpenRGB();
  const s = useFollow((x) => x.settings);
  const error = useFollow((x) => x.error);
  const rate = useFollow((x) => x.rate);
  const readingName = useFollow((x) => (x.reading && x.reading.key === x.settings.key ? x.reading.name : null));
  const usable = o.devices.filter((d) => !d.excluded && d.leds > 0);
  const dev = usable.find((d) => d.key === s.key) ?? null;
  const zoneLeds = dev ? (s.zone >= 0 && dev.zones[s.zone] ? dev.zones[s.zone].leds : dev.leds) : 0;
  const busy = !!o.busy;

  // A device that is gone (or none chosen yet): take the first one OpenRGB lists.
  useEffect(() => {
    if (o.phase === 'connected' && usable.length && !dev) setFollow({ key: usable[0].key });
  }, [o.phase, usable.length, dev]);

  return (
    <Panel title="Follow OpenRGB" className="follow-panel">
      {o.phase !== 'connected' && (
        <p className="hint">
          The keyboard can take its colours from one of your OpenRGB devices, so it joins the lighting OpenRGB already
          runs. This needs EA75 Studio's bridge and OpenRGB's SDK server.
          {o.phase === 'no-bridge' && <> The bridge is not running now: start it with <code>node bridge/server.ts</code>.</>}
        </p>
      )}
      {o.phase === 'checking' && <p className="hint">Looking for the bridge…</p>}
      {(o.phase === 'idle' || o.phase === 'no-bridge') && (
        <div className="btn-row"><Button small onClick={() => void check()} disabled={busy}>{o.phase === 'idle' ? 'Look for the bridge' : 'Check again'}</Button></div>
      )}
      {o.phase === 'ready' && (
        <div className="btn-row"><Button small onClick={() => void connect()} disabled={busy}>Connect to OpenRGB</Button></div>
      )}

      {o.phase === 'connected' && (
        <>
          <Toggle
            label="Follow an OpenRGB device"
            checked={s.on}
            onChange={(on) => setFollow({ on })}
            disabled={!usable.length}
            hint="Shows the device's colours instead of the layers. OpenRGB and the device are only read."
          />
          {!usable.length && <p className="hint">OpenRGB lists no device to follow.</p>}
          {usable.length > 0 && (
            <Select label="Device" value={dev?.key ?? usable[0].key} onChange={(key) => setFollow({ key })} options={usable.map((d) => ({ value: d.key, label: d.name }))} />
          )}
          {dev && dev.zones.length > 1 && (
            <Select
              label="LEDs"
              value={s.zone}
              onChange={(zone) => setFollow({ zone })}
              options={[{ value: -1, label: `All ${dev.leds} LEDs` }, ...dev.zones.map((z, i) => ({ value: i, label: `${z.name} (${z.leds})` }))]}
            />
          )}
          {zoneLeds > 1 && (
            <Segmented<FollowMapping>
              label="On the keys"
              value={s.mapping}
              onChange={(mapping) => setFollow({ mapping })}
              options={[
                { value: 'across', label: 'Across the keys', title: "The device's LEDs run left to right over the keyboard" },
                { value: 'one', label: 'One colour', title: 'Every key takes the average colour' },
              ]}
            />
          )}
          {s.on && (
            <p className={`hint${error ? ' err' : ''}`} aria-live={error ? 'polite' : 'off'}>
              {error ?? (readingName ? `Reading ${readingName} ${rate} time${rate === 1 ? '' : 's'} a second.` : 'Waiting for the first reading…')}
            </p>
          )}
        </>
      )}
      {!busy && o.error && <p className="hint err">{o.error}</p>}
    </Panel>
  );
}
