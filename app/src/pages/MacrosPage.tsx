import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Button, DirtyDot, Empty, IconButton, PageHead, Panel, Segmented, TextInput } from '../components/ui.tsx';
import { Icon } from '../components/icons.tsx';
import { applyMacros } from '../lib/actions.ts';
import { okToSend } from '../components/firstSend.ts';
import { useDevice } from '../lib/device.ts';
import { hidForCode } from '../lib/effects.ts';
import { textToSteps } from '../lib/macroText.ts';
import { editDoc, isDirty, useStore } from '../lib/store.ts';
import { HID_KEYS, keyName } from '../protocol/keycodes.ts';
import { MACRO, macroBytesUsed } from '../protocol/packets.ts';
import type { Macro, MacroEvent, MacroStep } from '../protocol/packets.ts';

type DelayMode = 'recorded' | 'fixed' | 'none';
const EVENTS: { value: MacroEvent; label: string }[] = [
  { value: 'keyDown', label: 'Key down' }, { value: 'keyUp', label: 'Key up' },
  { value: 'mouseDown', label: 'Mouse down' }, { value: 'mouseUp', label: 'Mouse up' },
];
// Mouse button codes in macro steps: 1 left, 2 right, 4 middle [unverified, from the related open-source drivers].
const MOUSE_BUTTONS = [{ value: 1, label: 'Left button' }, { value: 2, label: 'Right button' }, { value: 4, label: 'Middle button' }];
const KEY_OPTIONS = HID_KEYS.map((k) => ({ value: k.code, label: k.name }));

const stepLabel = (s: MacroStep) => (s.event.startsWith('mouse') ? MOUSE_BUTTONS.find((b) => b.value === s.code)?.label ?? `Button ${s.code}` : keyName(s.code));

export function MacrosPage() {
  const calm = useReducedMotion(); // reduced motion: fades only, no movement or size change
  const macros = useStore((s) => s.doc.macros);
  const lib = useStore((s) => s.lib);
  const { conn } = useDevice();
  const connected = conn.kind === 'connected';
  const [sel, setSel] = useState(0);
  const [recording, setRecording] = useState(false);
  const [delayMode, setDelayMode] = useState<DelayMode>('recorded');
  const [fixedDelay, setFixedDelay] = useState(30);
  const [text, setText] = useState('');
  const pad = useRef<HTMLDivElement>(null);
  const lastT = useRef(0);
  const m = macros[sel] as Macro | undefined;
  const used = macroBytesUsed(macros);
  const over = used > MACRO.BUDGET;
  const dirty = isDirty(lib, 'macros', macros);

  const setMacros = (fn: (ms: Macro[]) => Macro[], group?: string) => editDoc((d) => ({ ...d, macros: fn(d.macros) }), group);
  const setSteps = (fn: (s: MacroStep[]) => MacroStep[], group?: string) =>
    setMacros((ms) => ms.map((x, i) => (i === sel ? { ...x, steps: fn(x.steps) } : x)), group);

  const add = () => {
    setMacros((ms) => [...ms, { name: `Macro ${ms.length + 1}`, steps: [] }]);
    setSel(macros.length);
  };

  const delayNow = () => {
    const now = performance.now();
    const d = lastT.current ? now - lastT.current : 0;
    lastT.current = now;
    if (delayMode === 'none') return MACRO.MIN_DELAY;
    if (delayMode === 'fixed') return fixedDelay;
    return Math.max(MACRO.MIN_DELAY, Math.min(MACRO.MAX_DELAY, Math.round(d)));
  };
  const record = (event: MacroEvent, code: number) => {
    // The delay is the wait before the next step, so it belongs to the previous step.
    const d = delayNow();
    setSteps((s) => {
      const next = s.slice();
      if (next.length && delayMode === 'recorded') next[next.length - 1] = { ...next[next.length - 1], delayMs: d };
      next.push({ event, code, delayMs: delayMode === 'recorded' ? MACRO.MIN_DELAY : d });
      return next;
    }, 'rec');
  };

  useEffect(() => {
    if (!recording) return;
    lastT.current = 0;
    const down = (e: KeyboardEvent) => {
      if (e.repeat) { e.preventDefault(); return; }
      const c = hidForCode(e.code);
      if (c === undefined) return;
      e.preventDefault(); e.stopPropagation();
      record('keyDown', c);
    };
    const up = (e: KeyboardEvent) => {
      const c = hidForCode(e.code);
      if (c === undefined) return;
      e.preventDefault(); e.stopPropagation();
      record('keyUp', c);
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    return () => { window.removeEventListener('keydown', down, true); window.removeEventListener('keyup', up, true); };
  }, [recording, sel, delayMode, fixedDelay]); // eslint-disable-line react-hooks/exhaustive-deps

  const mouseCode = (b: number) => (b === 0 ? 1 : b === 2 ? 2 : b === 1 ? 4 : 0);

  const move = (i: number, d: number) => setSteps((s) => {
    const j = i + d;
    if (j < 0 || j >= s.length) return s;
    const n = s.slice();
    [n[i], n[j]] = [n[j], n[i]];
    return n;
  });

  return (
    <div className="layout-2">
      <div className="col-main">
        <PageHead
          title="Macros"
          lead="Record or write key and mouse sequences, then assign them to keys on the Key mapping page."
          actions={
            <>
              <DirtyDot dirty={dirty} />
              <Button tone="primary" onClick={() => okToSend('macros') && applyMacros()} disabled={!connected || over} icon={<Icon name="send" size={16} />}>Send macros</Button>
            </>
          }
        />
        {!m ? (
          <Empty>No macros yet. <Button small onClick={add} icon={<Icon name="plus" size={14} />}>New macro</Button></Empty>
        ) : (
          <>
            <div className="toolbar">
              <TextInput value={m.name} onChange={(v) => setMacros((ms) => ms.map((x, i) => (i === sel ? { ...x, name: v } : x)), `mn-${sel}`)} maxLength={32} />
              <Button tone={recording ? 'danger' : 'default'} onClick={() => setRecording(!recording)} icon={<Icon name={recording ? 'stop' : 'record'} size={15} />}>
                {recording ? 'Stop recording' : 'Record'}
              </Button>
              <Segmented
                name="Delays"
                value={delayMode}
                onChange={setDelayMode}
                options={[{ value: 'recorded', label: 'Recorded delays' }, { value: 'fixed', label: 'Fixed' }, { value: 'none', label: 'No delay' }]}
              />
              {delayMode === 'fixed' && (
                <input className="input input-num" type="number" min={MACRO.MIN_DELAY} max={MACRO.MAX_DELAY} value={fixedDelay} aria-label="Fixed delay in ms" onChange={(e) => setFixedDelay(Number(e.target.value) || MACRO.MIN_DELAY)} />
              )}
            </div>
            <AnimatePresence>
              {recording && (
                <motion.div
                  ref={pad}
                  className="rec-pad"
                  initial={calm ? { opacity: 0 } : { opacity: 0, height: 0 }}
                  animate={calm ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
                  exit={calm ? { opacity: 0 } : { opacity: 0, height: 0 }}
                  onMouseDown={(e) => { e.preventDefault(); const c = mouseCode(e.button); if (c) record('mouseDown', c); }}
                  onMouseUp={(e) => { const c = mouseCode(e.button); if (c) record('mouseUp', c); }}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  <span className="live-dot" /> Recording. Type on the keyboard; click inside this box to record mouse buttons.
                </motion.div>
              )}
            </AnimatePresence>

            <div className="steps" role="table" aria-label="Macro steps">
              <div className="step step-head" role="row">
                <span>#</span><span>Event</span><span>Key or button</span><span>Then wait</span><span />
              </div>
              {m.steps.length === 0 && <Empty>Press Record, or add steps from text.</Empty>}
              {m.steps.map((s, i) => (
                <div key={i} className={`step step-${s.event}`} role="row">
                  <span className="mono">{i + 1}</span>
                  <select className="select" value={s.event} aria-label="Event" onChange={(e) => setSteps((st) => st.map((x, j) => (j === i ? { ...x, event: e.target.value as MacroEvent, code: e.target.value.startsWith('mouse') ? 1 : x.code > 4 ? x.code : 0x04 } : x)))}>
                    {EVENTS.map((ev) => <option key={ev.value} value={ev.value}>{ev.label}</option>)}
                  </select>
                  <select className="select" value={s.code} aria-label="Key or button" onChange={(e) => setSteps((st) => st.map((x, j) => (j === i ? { ...x, code: Number(e.target.value) } : x)))}>
                    {(s.event.startsWith('mouse') ? MOUSE_BUTTONS : KEY_OPTIONS).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <label className="delay">
                    <input className="input input-num mono" type="number" min={MACRO.MIN_DELAY} max={MACRO.MAX_DELAY} value={s.delayMs} aria-label="Delay in ms" onChange={(e) => setSteps((st) => st.map((x, j) => (j === i ? { ...x, delayMs: Number(e.target.value) || MACRO.MIN_DELAY } : x)), `md-${i}`)} />
                    <span>ms</span>
                  </label>
                  <span className="step-tools">
                    <IconButton label="Insert a step above" onClick={() => setSteps((st) => [...st.slice(0, i), { ...s }, ...st.slice(i)])}><Icon name="plus" size={15} /></IconButton>
                    <IconButton label="Move up" onClick={() => move(i, -1)} disabled={i === 0}><Icon name="up" size={15} /></IconButton>
                    <IconButton label="Move down" onClick={() => move(i, 1)} disabled={i === m.steps.length - 1}><Icon name="down" size={15} /></IconButton>
                    <IconButton label="Delete step" onClick={() => setSteps((st) => st.filter((_, j) => j !== i))}><Icon name="trash" size={15} /></IconButton>
                  </span>
                </div>
              ))}
            </div>
            <div className="btn-row">
              <Button small onClick={() => setSteps((st) => [...st, { event: 'keyDown', code: 0x04, delayMs: 30 }, { event: 'keyUp', code: 0x04, delayMs: 30 }])} icon={<Icon name="plus" size={14} />}>Add key press</Button>
              <Button small tone="ghost" onClick={() => setSteps(() => [])} disabled={!m.steps.length}>Clear steps</Button>
            </div>
            <Panel title="Type text as a macro">
              <div className="inline-form">
                <TextInput value={text} onChange={setText} placeholder="Text to type (US layout)" maxLength={200} />
                <Button onClick={() => { setSteps((st) => [...st, ...textToSteps(text, 20)]); setText(''); }} disabled={!text}>Add</Button>
              </div>
              <p className="hint">Each character becomes a key press. Characters a US keyboard can't type are skipped.</p>
            </Panel>
          </>
        )}
      </div>

      <aside className="col-side">
        {macros.length > 0 && <Panel title="Macros" actions={<Button small onClick={add} disabled={macros.length >= MACRO.MAX} icon={<Icon name="plus" size={14} />}>New</Button>}>
          <ul className="macro-list">
            {macros.map((x, i) => (
              <li key={i}>
                <button type="button" className={`macro-item${i === sel ? ' is-on' : ''}`} onClick={() => { setSel(i); setRecording(false); }}>
                  <span className="mono slot">{i + 1}</span>
                  <span className="name">{x.name}</span>
                  <span className="hint">{x.steps.length} steps</span>
                </button>
                <IconButton label={`Delete ${x.name}`} onClick={() => { setMacros((ms) => ms.filter((_, j) => j !== i)); setSel(Math.max(0, sel - (i <= sel ? 1 : 0))); }}>
                  <Icon name="trash" size={15} />
                </IconButton>
              </li>
            ))}
          </ul>
          <p className="hint">Keys refer to macros by slot number. Deleting one moves the ones below it up a slot.</p>
        </Panel>}
        <Panel title="Keyboard memory">
          <div className={`budget${over ? ' is-over' : ''}`}>
            <motion.span className="budget-fill" animate={{ width: `${Math.min(100, (used / MACRO.BUDGET) * 100)}%` }} />
          </div>
          <p className={`hint${over ? ' err' : ''}`}>
            {used} of {MACRO.BUDGET} bytes and {macros.length} of {MACRO.MAX} macros used{over ? '. Too long to fit: remove some steps.' : ''}
          </p>
          {m && (
            <p className="hint">
              This macro: {m.steps.filter((s) => s.event === 'keyDown').length} key presses, {m.steps.filter((s) => s.event === 'mouseDown').length} clicks,
              {' '}{(m.steps.reduce((n, s) => n + s.delayMs, 0) / 1000).toFixed(2)} s long.
            </p>
          )}
          {m && m.steps.length > 0 && (
            <p className="hint mono macro-preview">{m.steps.filter((s) => s.event === 'keyDown' || s.event === 'mouseDown').slice(0, 24).map(stepLabel).join(' ')}</p>
          )}
        </Panel>
      </aside>
    </div>
  );
}
