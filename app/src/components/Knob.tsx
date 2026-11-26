// A knob for small stepped values (brightness and speed, 0–5), like the one on the keyboard: a 270° arc with a
// detent tick per step and the value in the middle. It is a slider for assistive tech: arrows step it, Home and End
// go to the ends, Page Up and Page Down step too, and dragging round the knob turns it.
import { useRef } from 'react';
import { Roll } from './Roll.tsx';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';

const SIZE = 112;
const C = SIZE / 2;
const R = 40;
const START = 135; // degrees, screen coordinates (0 = right, clockwise): bottom left
const SWEEP = 270;

const at = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180;
  return { x: C + Math.cos(a) * r, y: C + Math.sin(a) * r };
};
const arc = (from: number, to: number) => {
  const a = at(from, R), b = at(to, R);
  return `M${a.x.toFixed(2)} ${a.y.toFixed(2)}A${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
};

export function Knob(p: {
  label: string; value: number; min?: number; max?: number; onChange: (v: number) => void; disabled?: boolean; onCommit?: () => void;
}) {
  const min = p.min ?? 0, max = p.max ?? 5;
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const t = (p.value - min) / (max - min || 1);
  const angle = START + SWEEP * t;
  const dot = at(angle, 24);
  const set = (v: number) => {
    const n = Math.max(min, Math.min(max, Math.round(v)));
    if (n !== p.value) p.onChange(n);
  };

  const fromPointer = (e: ReactPointerEvent) => {
    const box = ref.current!.getBoundingClientRect();
    const deg = (Math.atan2(e.clientY - (box.top + box.height / 2), e.clientX - (box.left + box.width / 2)) * 180) / Math.PI;
    let a = (deg - START + 720) % 360;
    if (a > SWEEP) a = a > SWEEP + (360 - SWEEP) / 2 ? 0 : SWEEP; // the gap at the bottom snaps to the nearer end
    set(min + (a / SWEEP) * (max - min));
  };

  const onKey = (e: ReactKeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowUp: 1, PageUp: 1, ArrowLeft: -1, ArrowDown: -1, PageDown: -1 }[e.key];
    if (step) { e.preventDefault(); set(p.value + step); return; }
    if (e.key === 'Home') { e.preventDefault(); set(min); }
    if (e.key === 'End') { e.preventDefault(); set(max); }
  };

  return (
    <div className={`knob${p.disabled ? ' is-disabled' : ''}`}>
      <div
        ref={ref}
        className="knob-dial"
        role="slider"
        tabIndex={p.disabled ? -1 : 0}
        aria-label={p.label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={p.value}
        aria-disabled={p.disabled || undefined}
        onKeyDown={p.disabled ? undefined : onKey}
        onKeyUp={p.onCommit}
        onPointerDown={p.disabled ? undefined : (e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); fromPointer(e); }}
        onPointerMove={(e) => { if (dragging.current) fromPointer(e); }}
        onPointerUp={() => { if (dragging.current) { dragging.current = false; p.onCommit?.(); } }}
        onPointerCancel={() => { dragging.current = false; }}
      >
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden>
          <path d={arc(START, START + SWEEP)} className="knob-track" />
          {t > 0 && <path d={arc(START, angle)} className="knob-arc" />}
          {Array.from({ length: max - min + 1 }, (_, i) => {
            const a = START + (SWEEP * i) / (max - min || 1);
            const p1 = at(a, R + 7), p2 = at(a, R + 11);
            return <line key={i} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} className={`knob-tick${i <= p.value - min ? ' is-on' : ''}`} />;
          })}
          <circle cx={C} cy={C} r={30} className="knob-cap" />
          <circle cx={dot.x} cy={dot.y} r={3} className="knob-dot" />
        </svg>
        <span className="knob-value" aria-hidden><Roll value={p.value} /></span>
      </div>
      <span className="knob-label">{p.label}</span>
    </div>
  );
}
