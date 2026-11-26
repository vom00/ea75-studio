// The keyboard drawn to scale from the measured layout (1u = 19.05 mm). Static colors render through React; animated
// previews write fills straight to the SVG each frame.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { BOARD_H, BOARD_W, KEYS, UNIT_MM } from '../protocol/layout.ts';
import type { RGB } from '../protocol/packets.ts';
import { cssRgb, luminance } from '../lib/color.ts';

const U = 60; // px per key unit in SVG space
const PAD = 18;
const GAP = 4; // visual gap inside each key cell
const VW = BOARD_W * U + PAD * 2;
const VH = BOARD_H * U + PAD * 2;
const CAP = { r: 36, g: 39, b: 46 };

export type KeyboardTool = 'brush' | 'erase' | 'picker' | 'select' | 'focus' | 'none';

export interface KeyboardProps {
  colors?: ReadonlyMap<number, RGB>;
  animate?: (tMs: number) => Map<number, RGB>;
  tool?: KeyboardTool;
  selection?: readonly number[];
  focus?: number | null;
  legends?: ReadonlyMap<number, string>;
  marks?: ReadonlySet<number>;
  locked?: ReadonlySet<number>;
  onPaint?: (leds: number[], erase: boolean) => void;
  onStrokeEnd?: () => void;
  onPick?: (led: number) => void;
  onSelect?: (leds: number[], mode: 'replace' | 'add' | 'toggle') => void;
  onFocusKey?: (led: number) => void;
  onTap?: (led: number) => void;
  label?: string;
}

/** What a lit key looks like: the LED color over a dark cap. */
function capFill(c: RGB | undefined): RGB {
  if (!c) return CAP;
  return { r: CAP.r + c.r * (1 - CAP.r / 255), g: CAP.g + c.g * (1 - CAP.g / 255), b: CAP.b + c.b * (1 - CAP.b / 255) };
}
const ink = (fill: RGB) => (luminance(fill) > 0.36 ? '#121316' : '#e9eaee');
const glowAlpha = (c: RGB | undefined) => (c ? Math.min(1, Math.max(c.r, c.g, c.b) / 255) : 0);

interface Rects { x: number; y: number; w: number; h: number }
const keyRect = (k: (typeof KEYS)[number]): Rects => ({
  x: PAD + k.x * U + GAP / 2, y: PAD + k.y * U + GAP / 2, w: k.w * U - GAP, h: k.h * U - GAP,
});
/** The key under an SVG-space point (the gap between keys counts as the nearer key). */
const keyAtPoint = (x: number, y: number): number | null =>
  KEYS.find((k) => {
    const r = keyRect(k);
    return x >= r.x - GAP / 2 && x <= r.x + r.w + GAP / 2 && y >= r.y - GAP / 2 && y <= r.y + r.h + GAP / 2;
  })?.led ?? null;

export function Keyboard(p: KeyboardProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const caps = useRef(new Map<number, SVGRectElement>());
  const glows = useRef(new Map<number, SVGRectElement>());
  const texts = useRef(new Map<number, SVGTextElement>());
  const subs = useRef(new Map<number, SVGTextElement>());
  const keep = <T,>(m: Map<number, T>, led: number) => (el: T | null) => { if (el) m.set(led, el); else m.delete(led); };
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const stroke = useRef<{ active: boolean; last: number | null; start: { x: number; y: number } | null; pt: { x: number; y: number } | null; mods: boolean }>({ active: false, last: null, start: null, pt: null, mods: false });
  const sel = useMemo(() => new Set(p.selection ?? []), [p.selection]);
  const tool = p.tool ?? 'none';

  // Animated mode: write fills directly.
  const animRef = useRef(p.animate);
  animRef.current = p.animate;
  const animated = !!p.animate;
  useEffect(() => {
    if (!animated) return;
    let raf = 0;
    const tick = (t: number) => {
      const f = animRef.current?.(t);
      if (f) {
        for (const k of KEYS) {
          const c = f.get(k.led);
          const fill = capFill(c);
          caps.current.get(k.led)?.setAttribute('fill', cssRgb(fill));
          const g = glows.current.get(k.led);
          g?.setAttribute('fill', c ? cssRgb(c) : 'transparent');
          g?.setAttribute('opacity', String(glowAlpha(c) * 0.9));
          const i = ink(fill);
          texts.current.get(k.led)?.setAttribute('fill', i);
          subs.current.get(k.led)?.setAttribute('fill', i);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [animated]);

  const toSvg = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current!;
    const m = svg.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: pt.x, y: pt.y };
  };
  const ledAt = (e: { clientX: number; clientY: number }): number | null => {
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-led]');
    const v = el?.getAttribute('data-led');
    return v ? Number(v) : null;
  };

  const down = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const led = ledAt(e);
    const s = stroke.current;
    s.mods = e.shiftKey || e.ctrlKey || e.metaKey;
    if (tool === 'brush' || tool === 'erase') {
      svgRef.current?.setPointerCapture(e.pointerId);
      s.active = true;
      s.pt = toSvg(e);
      s.last = led;
      if (led !== null && !p.locked?.has(led)) p.onPaint?.([led], tool === 'erase');
    } else if (tool === 'picker') {
      if (led !== null) p.onPick?.(led);
    } else if (tool === 'select') {
      svgRef.current?.setPointerCapture(e.pointerId);
      const pt = toSvg(e);
      s.active = true;
      s.start = pt;
      setMarquee({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y });
    } else if (tool === 'focus') {
      if (led !== null) p.onFocusKey?.(led);
    } else if (led !== null) {
      p.onTap?.(led);
    }
  };

  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    const s = stroke.current;
    if (!s.active) return;
    if (tool === 'brush' || tool === 'erase') {
      // Sample along the path since the last event, so a fast drag doesn't skip keys.
      const to = toSvg(e);
      const from = s.pt ?? to;
      const n = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 8));
      const leds: number[] = [];
      for (let i = 1; i <= n; i++) {
        const led = keyAtPoint(from.x + ((to.x - from.x) * i) / n, from.y + ((to.y - from.y) * i) / n);
        if (led !== null && led !== s.last && !p.locked?.has(led) && !leds.includes(led)) leds.push(led);
        if (led !== null) s.last = led;
      }
      s.pt = to;
      if (leds.length) p.onPaint?.(leds, tool === 'erase');
    } else if (tool === 'select' && s.start) {
      const pt = toSvg(e);
      setMarquee({ x0: s.start.x, y0: s.start.y, x1: pt.x, y1: pt.y });
    }
  };

  const up = (e: ReactPointerEvent<SVGSVGElement>) => {
    const s = stroke.current;
    if (!s.active) return;
    s.active = false;
    if (tool === 'brush' || tool === 'erase') p.onStrokeEnd?.();
    if (tool === 'select' && s.start) {
      const pt = toSvg(e);
      const x0 = Math.min(s.start.x, pt.x), x1 = Math.max(s.start.x, pt.x);
      const y0 = Math.min(s.start.y, pt.y), y1 = Math.max(s.start.y, pt.y);
      if (x1 - x0 < 4 && y1 - y0 < 4) {
        const led = ledAt(e);
        if (led === null) { if (!s.mods) p.onSelect?.([], 'replace'); }
        else p.onSelect?.([led], s.mods ? 'toggle' : 'replace');
      } else {
        const hit = KEYS.filter((k) => {
          const r = keyRect(k);
          return r.x < x1 && r.x + r.w > x0 && r.y < y1 && r.y + r.h > y0;
        }).map((k) => k.led);
        p.onSelect?.(hit, s.mods ? 'add' : 'replace');
      }
      s.start = null;
      setMarquee(null);
    }
  };

  return (
    <div className={`keyboard tool-${tool}`}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${VW} ${VH}`}
        role="img"
        aria-label={p.label ?? 'Keyboard'}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <defs>
          <linearGradient id="kb-shine" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0.16" />
            <stop offset="0.45" stopColor="#fff" stopOpacity="0.03" />
            <stop offset="1" stopColor="#000" stopOpacity="0.18" />
          </linearGradient>
          <filter id="kb-glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="7" />
          </filter>
        </defs>
        <rect className="kb-case" x={4} y={4} width={VW - 8} height={VH - 8} rx={22} />
        <g filter="url(#kb-glow)" className="kb-glow-layer">
          {KEYS.map((k) => {
            const r = keyRect(k);
            const c = animated ? undefined : p.colors?.get(k.led);
            return (
              <rect
                key={k.led}
                ref={keep(glows.current, k.led)}
                x={r.x + 3} y={r.y + 3} width={r.w - 6} height={r.h - 6} rx={8}
                fill={c ? cssRgb(c) : 'transparent'}
                opacity={glowAlpha(c) * 0.9}
              />
            );
          })}
        </g>
        {KEYS.map((k) => {
          const r = keyRect(k);
          const c = animated ? undefined : p.colors?.get(k.led);
          const fill = capFill(c);
          const color = ink(fill);
          const selected = sel.has(k.led);
          const focused = p.focus === k.led;
          const locked = p.locked?.has(k.led);
          const legend = p.legends?.get(k.led);
          const small = k.label.length > 3;
          return (
            <g key={k.led} data-led={k.led} className={`kb-key${selected ? ' is-selected' : ''}${focused ? ' is-focused' : ''}${locked ? ' is-locked' : ''}`}>
              <rect
                ref={keep(caps.current, k.led)}
                className="kb-cap"
                x={r.x} y={r.y} width={r.w} height={r.h} rx={9}
                fill={cssRgb(fill)}
              />
              <rect className="kb-shine" x={r.x + 3} y={r.y + 2} width={r.w - 6} height={r.h - 8} rx={7} fill="url(#kb-shine)" pointerEvents="none" />
              <text
                ref={keep(texts.current, k.led)}
                x={r.x + 9} y={r.y + 22}
                fill={color}
                className={`kb-label${small ? ' is-small' : ''}`}
                pointerEvents="none"
              >
                {k.label}
              </text>
              {legend ? (
                <text
                  ref={keep(subs.current, k.led)}
                  x={r.x + 9} y={r.y + r.h - 9} fill={color} className="kb-legend" pointerEvents="none"
                >
                  {legend.length > Math.floor(r.w / 7.2) ? legend.slice(0, Math.max(3, Math.floor(r.w / 7.2) - 1)) + '…' : legend}
                </text>
              ) : k.sub ? (
                <text
                  ref={keep(subs.current, k.led)}
                  x={r.x + 9} y={r.y + r.h - 10} fill={color} className="kb-sub" pointerEvents="none"
                >
                  {k.sub}
                </text>
              ) : null}
              {p.marks?.has(k.led) && <circle cx={r.x + r.w - 9} cy={r.y + 9} r={3.5} className="kb-mark" pointerEvents="none" />}
              {(selected || focused) && (
                <rect className="kb-ring" x={r.x - 2.5} y={r.y - 2.5} width={r.w + 5} height={r.h + 5} rx={11} pointerEvents="none" />
              )}
            </g>
          );
        })}
        {marquee && (
          <rect
            className="kb-marquee"
            x={Math.min(marquee.x0, marquee.x1)} y={Math.min(marquee.y0, marquee.y1)}
            width={Math.abs(marquee.x1 - marquee.x0)} height={Math.abs(marquee.y1 - marquee.y0)}
          />
        )}
      </svg>
      <p className="kb-scale" aria-hidden>
        1u = {UNIT_MM} mm · {(BOARD_W * UNIT_MM).toFixed(0)} × {(BOARD_H * UNIT_MM).toFixed(0)} mm key area
      </p>
    </div>
  );
}

/** Key centers in layout units, for gradients across a selection. */
export const KEY_CENTERS = new Map(KEYS.map((k) => [k.led, { x: k.x + k.w / 2, y: k.y + k.h / 2 }]));
