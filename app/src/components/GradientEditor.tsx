// Gradient across the selected keys: draggable stops, OKLab interpolation, four directions.
import { useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { rgbToHex, sampleGradient } from '../lib/color.ts';
import type { GradientStop } from '../lib/color.ts';
import { KEY_CENTERS } from './Keyboard.tsx';
import { Button, Segmented } from './ui.tsx';

type Dir = 'h' | 'v' | 'd' | 'r';

/** Maps each LED to its color along the gradient, measured across the bounds of `leds`. */
export function gradientColors(stops: readonly GradientStop[], leds: readonly number[], dir: Dir, reverse: boolean): Record<string, string> {
  const pts = leds.map((l) => ({ l, ...KEY_CENTERS.get(l)! })).filter((p) => p.x !== undefined);
  if (!pts.length) return {};
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const maxR = Math.max(1e-6, ...pts.map((p) => Math.hypot(p.x - cx, (p.y - cy) * 1.5)));
  const norm = (v: number, a: number, b: number) => (b - a < 1e-6 ? 0 : (v - a) / (b - a));
  const out: Record<string, string> = {};
  for (const p of pts) {
    let t = dir === 'h' ? norm(p.x, x0, x1)
      : dir === 'v' ? norm(p.y, y0, y1)
      : dir === 'd' ? norm(p.x + p.y * 1.5, x0 + y0 * 1.5, x1 + y1 * 1.5)
      : Math.hypot(p.x - cx, (p.y - cy) * 1.5) / maxR;
    if (reverse) t = 1 - t;
    out[p.l] = rgbToHex(sampleGradient(stops, t));
  }
  return out;
}

export function GradientEditor(p: { color: string; targets: readonly number[]; onApply: (colors: Record<string, string>) => void; onPreview?: (colors: Record<string, string> | null) => void }) {
  const [stops, setStops] = useState<GradientStop[]>([{ at: 0, color: '#ff3d6e' }, { at: 1, color: '#2ec5ff' }]);
  const [active, setActive] = useState(0);
  const [dir, setDir] = useState<Dir>('h');
  const [reverse, setReverse] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);

  const sorted = [...stops].map((s, i) => ({ ...s, i })).sort((a, b) => a.at - b.at);
  const css = `linear-gradient(90deg, ${Array.from({ length: 13 }, (_, i) => `${rgbToHex(sampleGradient(stops, i / 12))} ${(i / 12) * 100}%`).join(', ')})`;

  const posOf = (e: { clientX: number }) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  };

  const addAt = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('.stop')) return;
    const at = posOf(e);
    const next = [...stops, { at, color: p.color }];
    setStops(next);
    setActive(next.length - 1);
  };

  const preview = (s: GradientStop[] = stops, d: Dir = dir, rv = reverse) => p.onPreview?.(gradientColors(s, p.targets, d, rv));

  return (
    <div className="gradient">
      <div className="gradient-bar" ref={bar} style={{ background: css }} onPointerDown={addAt} title="Click to add a stop with the current color">
        {stops.map((s, i) => (
          <button
            key={i}
            type="button"
            className={`stop${i === active ? ' is-on' : ''}`}
            style={{ left: `${s.at * 100}%`, background: s.color }}
            aria-label={`Stop at ${Math.round(s.at * 100)}%`}
            onPointerDown={(e) => { e.stopPropagation(); setActive(i); drag.current = i; e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={(e) => {
              if (drag.current !== i) return;
              const at = posOf(e);
              setStops((o) => o.map((x, j) => (j === i ? { ...x, at } : x)));
            }}
            onPointerUp={() => { drag.current = null; preview(); }}
          />
        ))}
      </div>
      <div className="gradient-tools">
        <Button small onClick={() => { const n = stops.map((s, j) => (j === active ? { ...s, color: p.color } : s)); setStops(n); preview(n); }}>
          Use current color
        </Button>
        <Button small tone="ghost" disabled={stops.length <= 2} onClick={() => { setStops(stops.filter((_, j) => j !== active)); setActive(0); }}>
          Remove stop
        </Button>
        <Button small tone="ghost" onClick={() => { setReverse(!reverse); preview(stops, dir, !reverse); }} active={reverse}>
          Reverse
        </Button>
      </div>
      <Segmented
        label="Direction"
        value={dir}
        onChange={(d) => { setDir(d); preview(stops, d); }}
        options={[
          { value: 'h', label: '→', title: 'Left to right' },
          { value: 'v', label: '↓', title: 'Top to bottom' },
          { value: 'd', label: '↘', title: 'Diagonal' },
          { value: 'r', label: '◎', title: 'From the center' },
        ]}
      />
      <p className="hint">{sorted.length} stops · applies to {p.targets.length} key{p.targets.length === 1 ? '' : 's'} {p.targets.length === 80 ? '(nothing selected: all keys)' : ''}</p>
      <Button tone="primary" onClick={() => p.onApply(gradientColors(stops, p.targets, dir, reverse))} disabled={!p.targets.length}>
        Apply gradient
      </Button>
    </div>
  );
}
