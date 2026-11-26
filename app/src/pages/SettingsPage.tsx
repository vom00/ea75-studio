import { Button, DirtyDot, PageHead, Panel, Segmented, Toggle } from '../components/ui.tsx';
import { Icon } from '../components/icons.tsx';
import { OpenRGBPanel } from '../components/OpenRGBPanel.tsx';
import { applyOptions, syncClock } from '../lib/actions.ts';
import { okToSend } from '../components/firstSend.ts';
import { device, useDevice } from '../lib/device.ts';
import { editDoc, isDirty, useStore } from '../lib/store.ts';
import { BLOCKED_FUNCTIONS, CMD_USAGE_PAGE, DONGLE_PID, DONGLE_VID, LCD_USAGE_PAGE, USB_PID, USB_VID } from '../protocol/constants.ts';
import type { BlockedId } from '../protocol/constants.ts';
import { BlockedCommandError, refuse } from '../protocol/guard.ts';
import type { KeyboardOptions } from '../protocol/packets.ts';

const hex4 = (n: number) => n.toString(16).toUpperCase().padStart(4, '0');

export function SettingsPage() {
  const o = useStore((s) => s.doc.options);
  const lib = useStore((s) => s.lib);
  const { conn } = useDevice();
  const connected = conn.kind === 'connected';
  const dirty = isDirty(lib, 'options', o);
  const set = (p: Partial<KeyboardOptions>) => editDoc((d) => ({ ...d, options: { ...d.options, ...p } }));

  const tryBlocked = (id: BlockedId) => {
    try {
      refuse(id);
    } catch (e) {
      if (e instanceof BlockedCommandError) device.log('error', e.message);
    }
  };

  return (
    <div className="layout-1">
      <PageHead
        title="Settings"
        lead="Options stored on the keyboard. The bytes match what the maker's app sends for the same settings (captured on your keyboard)."
        actions={
          <>
            <DirtyDot dirty={dirty} />
            <Button tone="primary" onClick={() => okToSend('settings') && applyOptions()} disabled={!connected} icon={<Icon name="send" size={16} />}>Send options</Button>
          </>
        }
      />
      <div className="grid-2">
        <Panel title="Typing">
          <Segmented
            label="Key response time"
            value={o.response}
            onChange={(v) => set({ response: v })}
            options={[1, 2, 3, 4, 5].map((v) => ({ value: v, label: String(v), title: `Level ${v}` }))}
          />
          <p className="hint">Level 1 reacts fastest (about 2–3 ms on USB); level 5 filters the most chatter (about 17–18 ms).</p>
          <Toggle
            label="Fn key: Toggle instead of Momentary"
            hint="The maker's app has this as Momentary / Toggle on its key mapping page. Momentary (off) is the usual hold-Fn behavior; Toggle should make a Fn press switch layers [unverified]."
            checked={o.fnSwitch}
            onChange={(v) => set({ fnSwitch: v })}
          />
        </Panel>
        <Panel title="Lock keys (for games)">
          <Toggle label="Disable the Windows key" checked={o.disableWin} onChange={(v) => set({ disableWin: v })} />
          <Toggle label="Disable Alt+Tab" checked={o.disableAltTab} onChange={(v) => set({ disableAltTab: v })} />
          <Toggle label="Disable Alt+F4" checked={o.disableAltF4} onChange={(v) => set({ disableAltF4: v })} />
        </Panel>
        <Panel title="Power">
          <Segmented
            label="Sleep after"
            value={o.sleep}
            onChange={(v) => set({ sleep: v })}
            options={[{ value: 0, label: 'Never' }, { value: 1, label: '1 min' }, { value: 2, label: '5 min' }, { value: 3, label: '30 min' }]}
          />
          <p className="hint">Sleep applies on battery. The lights turn off; any key wakes the keyboard.</p>
        </Panel>
        <Panel title="Clock">
          <p className="hint">The screen shows the time. Sync it to this computer's clock; the official app does this every time it starts.</p>
          <Button onClick={() => syncClock()} disabled={!connected} icon={<Icon name="clock" size={16} />}>Sync clock now</Button>
        </Panel>
        <OpenRGBPanel />
        <Panel title="Not available in this app" className="blocked-panel">
          <p className="hint">
            These features exist in the maker's app. This app refuses them in code: nothing is sent, and there is no command for them to send.
            Use the maker's tools if you need them.
          </p>
          <div className="blocked-list">
            {BLOCKED_FUNCTIONS.filter((b) => b.id !== 'unknown-opcode' && b.id !== 'side-light').map((b) => (
              <button key={b.id} type="button" className="blocked" onClick={() => tryBlocked(b.id)} title="Refused by this app">
                <Icon name="lock" size={16} />
                <span>
                  <b>{b.name}</b>
                  <small>{b.why}</small>
                </span>
              </button>
            ))}
          </div>
        </Panel>
        <Panel title="Device">
          <dl className="facts mono">
            <dt>USB keyboard</dt><dd>{hex4(USB_VID)}:{hex4(USB_PID)}</dd>
            <dt>Settings interface</dt><dd>usage page {hex4(CMD_USAGE_PAGE)}, 64-byte feature reports</dd>
            <dt>Screen interface</dt><dd>usage page {hex4(LCD_USAGE_PAGE)}, 4096-byte reports</dd>
            <dt>2.4G receiver</dt><dd>{hex4(DONGLE_VID)}:{hex4(DONGLE_PID)} (settings need the cable)</dd>
            <dt>Status</dt><dd>{conn.kind === 'connected' ? `${conn.product}${conn.demo ? ' (simulated)' : ''}${conn.hasLcd ? ', screen ready' : ''}` : conn.kind}</dd>
          </dl>
          <p className="hint">The full protocol notes are in analysis/PROTOCOL.md next to this app.</p>
        </Panel>
      </div>
    </div>
  );
}
