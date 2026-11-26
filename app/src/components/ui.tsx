// Small UI primitives shared by every page.
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { useId } from 'react';
import { Roll } from './Roll.tsx';

type Tone = 'default' | 'primary' | 'ghost' | 'danger';

export function Button(p: {
  children: ReactNode; onClick?: () => void; tone?: Tone; disabled?: boolean; title?: string; small?: boolean;
  type?: 'button' | 'submit'; active?: boolean; icon?: ReactNode; pressed?: boolean; onPointerEnter?: () => void;
}) {
  return (
    <motion.button
      type={p.type ?? 'button'}
      className={`btn btn-${p.tone ?? 'default'}${p.small ? ' btn-sm' : ''}${p.active ? ' is-active' : ''}`}
      onClick={p.onClick}
      onPointerEnter={p.onPointerEnter}
      disabled={p.disabled}
      title={p.title}
      aria-pressed={p.pressed}
      whileTap={p.disabled ? undefined : { scale: 0.97 }}
      transition={{ type: 'spring', bounce: 0.15, visualDuration: 0.12 }}
    >
      {p.icon}
      {p.children}
    </motion.button>
  );
}

export function IconButton(p: { label: string; onClick?: () => void; children: ReactNode; disabled?: boolean; active?: boolean }) {
  return (
    <motion.button
      type="button"
      className={`icon-btn${p.active ? ' is-active' : ''}`}
      aria-label={p.label}
      title={p.label}
      onClick={p.onClick}
      disabled={p.disabled}
      whileTap={p.disabled ? undefined : { scale: 0.97 }}
    >
      {p.children}
    </motion.button>
  );
}

export function Slider(p: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void;
  format?: (v: number) => string; disabled?: boolean; onCommit?: () => void;
}) {
  const id = useId();
  const pct = ((p.value - p.min) / (p.max - p.min || 1)) * 100;
  return (
    <div className={`field slider${p.disabled ? ' is-disabled' : ''}`}>
      <div className="field-row">
        <label htmlFor={id}>{p.label}</label>
        <output htmlFor={id} className="mono"><Roll value={p.format ? p.format(p.value) : p.value} /></output>
      </div>
      <input
        id={id}
        type="range"
        min={p.min}
        max={p.max}
        step={p.step ?? 1}
        value={p.value}
        disabled={p.disabled}
        style={{ ['--pct' as string]: `${pct}%` }}
        onChange={(e) => p.onChange(Number(e.target.value))}
        onPointerUp={p.onCommit}
        onKeyUp={p.onCommit}
      />
    </div>
  );
}

export function Segmented<T extends string | number>(p: {
  label?: string; value: T; options: readonly { value: T; label: ReactNode; title?: string; disabled?: boolean }[]; onChange: (v: T) => void;
  name?: string;
}) {
  const layoutId = useId();
  return (
    <div className="field">
      {p.label && <span className="field-label">{p.label}</span>}
      <div className="segmented" role="radiogroup" aria-label={p.label ?? p.name}>
        {p.options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={o.value === p.value}
            title={o.title}
            disabled={o.disabled}
            className={o.value === p.value ? 'is-on' : ''}
            onClick={() => p.onChange(o.value)}
          >
            {o.value === p.value && <motion.span layoutId={layoutId} className="seg-thumb" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
            <span className="seg-label">{o.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function Toggle(p: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; hint?: ReactNode; disabled?: boolean }) {
  const id = useId();
  return (
    <div className={`toggle-row${p.disabled ? ' is-disabled' : ''}`}>
      <div>
        <label htmlFor={id}>{p.label}</label>
        {p.hint && <p className="hint">{p.hint}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={p.checked}
        disabled={p.disabled}
        className={`switch${p.checked ? ' is-on' : ''}`}
        onClick={() => p.onChange(!p.checked)}
      >
        <motion.span className="switch-knob" initial={false} animate={{ x: p.checked ? 16 : 0 }} transition={{ type: 'spring', bounce: 0.15, visualDuration: 0.18 }} />
      </button>
    </div>
  );
}

export function Panel(p: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`panel ${p.className ?? ''}`}>
      {(p.title || p.actions) && (
        <header className="panel-head">
          {p.title && <h2>{p.title}</h2>}
          {p.actions && <div className="panel-actions">{p.actions}</div>}
        </header>
      )}
      {p.children}
    </section>
  );
}

export function PageHead(p: { title: string; lead?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h1>{p.title}</h1>
        {p.lead && <p className="lead">{p.lead}</p>}
      </div>
      {p.actions && <div className="page-actions">{p.actions}</div>}
    </header>
  );
}

export function Badge(p: { children: ReactNode; tone?: 'ok' | 'warn' | 'err' | 'muted' | 'accent'; title?: string }) {
  return <span className={`badge badge-${p.tone ?? 'muted'}`} title={p.title}>{p.children}</span>;
}

export function Select<T extends string | number>(p: {
  label?: string; value: T; options: readonly { value: T; label: string; group?: string }[]; onChange: (v: T) => void; disabled?: boolean;
}) {
  const id = useId();
  const groups = [...new Set(p.options.map((o) => o.group ?? ''))];
  const opt = (o: { value: T; label: string }) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>;
  return (
    <div className="field">
      {p.label && <label className="field-label" htmlFor={id}>{p.label}</label>}
      <select
        id={id}
        className="select"
        value={String(p.value)}
        disabled={p.disabled}
        onChange={(e) => {
          const o = p.options.find((x) => String(x.value) === e.target.value);
          if (o) p.onChange(o.value);
        }}
      >
        {groups.length > 1
          ? groups.map((g) => <optgroup key={g} label={g || 'Other'}>{p.options.filter((o) => (o.group ?? '') === g).map(opt)}</optgroup>)
          : p.options.map(opt)}
      </select>
    </div>
  );
}

export function TextInput(p: { label?: string; value: string; onChange: (v: string) => void; placeholder?: string; mono?: boolean; maxLength?: number; onEnter?: () => void }) {
  const id = useId();
  return (
    <div className="field">
      {p.label && <label className="field-label" htmlFor={id}>{p.label}</label>}
      <input
        id={id}
        className={`input${p.mono ? ' mono' : ''}`}
        value={p.value}
        placeholder={p.placeholder}
        maxLength={p.maxLength}
        onChange={(e) => p.onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') p.onEnter?.(); }}
      />
    </div>
  );
}

/** Shows that the on-screen state differs from what the keyboard holds. */
export function DirtyDot(p: { dirty: boolean }) {
  return p.dirty ? <span className="dirty-dot" title="Changed since last sent to the keyboard">Not sent</span> : <span className="synced" title="Matches what was last sent">Sent</span>;
}

export function Empty(p: { children: ReactNode }) {
  return <div className="empty">{p.children}</div>;
}
