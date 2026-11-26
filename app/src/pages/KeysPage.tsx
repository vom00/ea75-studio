import { useEffect, useMemo, useState } from 'react';
import { Keyboard } from '../components/Keyboard.tsx';
import { Button, DirtyDot, Empty, PageHead, Panel, Segmented, Select } from '../components/ui.tsx';
import { Icon } from '../components/icons.tsx';
import { applyLayer } from '../lib/actions.ts';
import { okToSend } from '../components/firstSend.ts';
import { useDevice } from '../lib/device.ts';
import { hidForCode } from '../lib/effects.ts';
import { editDoc, editUi, isDirty, useStore } from '../lib/store.ts';
import { HID_KEYS, MEDIA_KEYS, MOUSE_FNS, Mod, WINDOWS_SHORTCUTS, describeAction, keyName } from '../protocol/keycodes.ts';
import type { KeyAction, MacroMode, MouseFn } from '../protocol/keycodes.ts';
import { KEYS } from '../protocol/layout.ts';

type Kind = KeyAction['kind'] | 'shortcut';
const FN_HID = 0xaf;
// Keys the app won't let you remap: the Fn key itself (you could lose the Fn layer) and keys the layout marks as fixed.
const LOCKED = new Set(KEYS.filter((k) => k.fnLocked || k.hid === FN_HID).map((k) => k.led));
const MODS: { bit: number; label: string }[] = [
  { bit: Mod.Ctrl, label: 'Ctrl' }, { bit: Mod.Shift, label: 'Shift' }, { bit: Mod.Alt, label: 'Alt' }, { bit: Mod.Win, label: 'Win' },
];
const MACRO_MODES: { value: MacroMode; label: string }[] = [
  { value: 'once', label: 'Play once' }, { value: 'repeat', label: 'Play N times' }, { value: 'toggle', label: 'Until pressed again' },
  { value: 'hold', label: 'While held' }, { value: 'click', label: 'Click to play' },
];
const KEY_OPTIONS = HID_KEYS.map((k) => ({ value: k.code, label: k.name }));

const short = (a: KeyAction, names: string[]) => {
  const d = describeAction(a, names);
  return d.replace('Left click', 'LMB').replace('Right click', 'RMB').replace('Middle click', 'MMB');
};

export function KeysPage() {
  const layer = useStore((s) => s.ui.layer);
  const focus = useStore((s) => s.ui.keyFocus);
  const keymap = useStore((s) => s.doc.keymap);
  const macros = useStore((s) => s.doc.macros);
  const lib = useStore((s) => s.lib);
  const { conn } = useDevice();
  const connected = conn.kind === 'connected';
  const map = keymap[layer];
  const dirty = isDirty(lib, layer === 'top' ? 'keymapTop' : 'keymapFn', map);
  const names = macros.map((m) => m.name);

  const key = KEYS.find((k) => k.led === focus) ?? null;
  const action: KeyAction = (key && map[key.index]) || { kind: 'default' };
  const [kind, setKind] = useState<Kind>(action.kind);
  const [capturing, setCapturing] = useState(false);
  useEffect(() => { setKind(action.kind); setCapturing(false); }, [focus, layer]); // eslint-disable-line react-hooks/exhaustive-deps

  const legends = useMemo(() => new Map(KEYS.filter((k) => map[k.index]).map((k) => [k.led, short(map[k.index], names)])), [map, names]);
  const marks = useMemo(() => new Set(legends.keys()), [legends]);

  const setAction = (a: KeyAction) => {
    if (!key) return;
    editDoc((d) => {
      const next = { ...d.keymap[layer] };
      if (a.kind === 'default') delete next[key.index];
      else next[key.index] = a;
      return { ...d, keymap: { ...d.keymap, [layer]: next } };
    });
  };

  // Capture the next key press as the new key.
  useEffect(() => {
    if (!capturing) return;
    const on = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const code = hidForCode(e.code);
      if (code === undefined) return;
      if (['ControlLeft', 'ShiftLeft', 'AltLeft', 'MetaLeft', 'ControlRight', 'ShiftRight', 'AltRight'].includes(e.code) && !e.repeat) {
        setAction({ kind: 'key', mods: 0, code });
      } else {
        const mods = (e.ctrlKey ? Mod.Ctrl : 0) | (e.shiftKey ? Mod.Shift : 0) | (e.altKey ? Mod.Alt : 0) | (e.metaKey ? Mod.Win : 0);
        setAction({ kind: 'key', mods, code });
      }
      setCapturing(false);
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [capturing]); // eslint-disable-line react-hooks/exhaustive-deps

  const keyAction = action.kind === 'key' ? action : { kind: 'key' as const, mods: 0, code: key?.hid ?? 0x04 };
  const remapped = Object.keys(map).length;

  return (
    <div className="layout-2">
      <div className="col-main">
        <PageHead
          title="Key mapping"
          lead="Change what any key sends, on the normal layer or while Fn is held. The keyboard stores the whole layer."
          actions={
            <>
              <DirtyDot dirty={dirty} />
              <Button tone="primary" onClick={() => okToSend('keymap') && applyLayer(layer)} disabled={!connected} icon={<Icon name="send" size={16} />}>
                Send {layer === 'top' ? 'main' : 'Fn'} layer
              </Button>
            </>
          }
        />
        <div className="toolbar">
          <Segmented
            name="Layer"
            value={layer}
            onChange={(v) => editUi({ layer: v })}
            options={[{ value: 'top', label: 'Main layer' }, { value: 'fn', label: 'Fn layer' }]}
          />
          <span className="toolbar-info">{remapped ? `${remapped} key${remapped === 1 ? '' : 's'} changed on this layer` : 'No changes on this layer'}</span>
          {remapped > 0 && (
            <Button small tone="ghost" onClick={() => editDoc((d) => ({ ...d, keymap: { ...d.keymap, [layer]: {} } }))}>Restore all to default</Button>
          )}
        </div>
        <div className="stage">
          <Keyboard tool="focus" focus={focus} onFocusKey={(led) => editUi({ keyFocus: led })} legends={legends} marks={marks} locked={LOCKED} label="Pick a key to remap" />
        </div>
        <p className="hint">
          Not offered: open a program, open a website and type text. On this keyboard those only work while the maker's app runs in the background,
          because the keyboard just sends a key and the app does the rest. Use a macro to type text.
        </p>
      </div>

      <aside className="col-side">
        <Panel title={key ? `${key.label}${key.sub ? ` ${key.sub}` : ''} · ${layer === 'top' ? 'main layer' : 'Fn layer'}` : 'Key'}>
          {!key && <Empty>Click a key on the keyboard.</Empty>}
          {key && LOCKED.has(key.led) && <p className="hint">This key can't be changed here, so you can't lock yourself out of the Fn layer.</p>}
          {key && !LOCKED.has(key.led) && (
            <>
              <p className="now">Now: <b>{describeAction(action, names)}</b></p>
              <Select<Kind>
                label="Action"
                value={kind}
                onChange={setKind}
                options={[
                  { value: 'default', label: 'Default' },
                  { value: 'key', label: 'Key or shortcut' },
                  { value: 'shortcut', label: 'Windows action' },
                  { value: 'media', label: 'Media and launch' },
                  { value: 'mouse', label: 'Mouse' },
                  { value: 'macro', label: 'Macro' },
                  { value: 'multi', label: 'Several keys at once' },
                  { value: 'disabled', label: 'Disabled' },
                ]}
              />

              {kind === 'default' && <Button onClick={() => setAction({ kind: 'default' })} disabled={action.kind === 'default'}>Restore {key.label}</Button>}
              {kind === 'disabled' && <Button tone="danger" onClick={() => setAction({ kind: 'disabled' })} disabled={action.kind === 'disabled'}>Turn this key off</Button>}

              {kind === 'key' && (
                <div className="stack">
                  <div className="mod-row" role="group" aria-label="Modifiers">
                    {MODS.map((m) => (
                      <button
                        key={m.bit}
                        type="button"
                        className={`chip${keyAction.mods & m.bit ? ' is-on' : ''}`}
                        aria-pressed={!!(keyAction.mods & m.bit)}
                        onClick={() => setAction({ ...keyAction, mods: keyAction.mods ^ m.bit })}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <Select label="Key" value={keyAction.code} onChange={(code) => setAction({ ...keyAction, code })} options={KEY_OPTIONS} />
                  <Button onClick={() => setCapturing(true)} active={capturing} icon={<Icon name="keyboard" size={16} />}>
                    {capturing ? 'Press a key or shortcut…' : 'Record a key press'}
                  </Button>
                </div>
              )}

              {kind === 'shortcut' && (
                <div className="option-list">
                  {WINDOWS_SHORTCUTS.map((s) => (
                    <button key={s.name} type="button" className={`option${JSON.stringify(action) === JSON.stringify(s.action) ? ' is-on' : ''}`} onClick={() => setAction(s.action)}>
                      <span>{s.name}</span>
                      <span className="mono hint">{describeAction(s.action)}</span>
                    </button>
                  ))}
                </div>
              )}

              {kind === 'media' && (
                <Select
                  label="Media or launch key"
                  value={action.kind === 'media' ? action.usage : -1}
                  onChange={(usage) => usage >= 0 && setAction({ kind: 'media', usage })}
                  options={[{ value: -1, label: 'Choose…', group: 'Media' }, ...MEDIA_KEYS.map((m) => ({ value: m.usage, label: m.name, group: m.group }))]}
                />
              )}

              {kind === 'mouse' && (
                <Select<MouseFn | ''>
                  label="Mouse action"
                  value={action.kind === 'mouse' ? action.fn : ''}
                  onChange={(fn) => fn && setAction({ kind: 'mouse', fn })}
                  options={[{ value: '', label: 'Choose…' }, ...MOUSE_FNS.map((m) => ({ value: m.fn, label: m.name }))]}
                />
              )}

              {kind === 'macro' && (
                macros.length === 0 ? <p className="hint">Make a macro on the Macros page first.</p> : (
                  <div className="stack">
                    <Select
                      label="Macro"
                      value={action.kind === 'macro' ? action.slot : -1}
                      onChange={(slot) => slot >= 0 && setAction({ kind: 'macro', slot, mode: action.kind === 'macro' ? action.mode : 'once', count: action.kind === 'macro' ? action.count : 1 })}
                      options={[{ value: -1, label: 'Choose…' }, ...macros.map((m, i) => ({ value: i, label: `${i + 1}. ${m.name}` }))]}
                    />
                    {action.kind === 'macro' && (
                      <>
                        <Select label="Play" value={action.mode} onChange={(mode) => setAction({ ...action, mode })} options={MACRO_MODES} />
                        {action.mode === 'repeat' && (
                          <label className="field">
                            <span className="field-label">Times (1–255)</span>
                            <input className="input input-num" type="number" min={1} max={255} value={action.count} onChange={(e) => setAction({ ...action, count: Math.max(1, Math.min(255, Number(e.target.value) || 1)) })} />
                          </label>
                        )}
                        <p className="hint">Send the macros too, so the slot on the keyboard holds this macro.</p>
                      </>
                    )}
                  </div>
                )
              )}

              {kind === 'multi' && (
                <div className="stack">
                  {[0, 1, 2].map((i) => {
                    const codes = action.kind === 'multi' ? action.codes : [];
                    return (
                      <Select
                        key={i}
                        label={`Key ${i + 1}`}
                        value={codes[i] ?? 0}
                        onChange={(c) => {
                          const next = codes.slice();
                          next[i] = c;
                          setAction({ kind: 'multi', codes: next.filter((x) => x) });
                        }}
                        options={[{ value: 0, label: '(none)' }, ...KEY_OPTIONS]}
                      />
                    );
                  })}
                  <p className="hint">Up to three keys pressed together, for example {keyName(0xe0)} + {keyName(0xe1)} + {keyName(0x29)}.</p>
                </div>
              )}
            </>
          )}
        </Panel>
      </aside>
    </div>
  );
}
