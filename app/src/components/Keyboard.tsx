// The keyboard drawn to scale from the measured layout (1u = 19.05 mm). Static colors render through React (one
// memoised key at a time); animated previews write fills straight to the SVG each frame.
// Keys are reachable from the keyboard: one Tab stop (roving), arrows move between keys, Enter or Space uses the
// current tool on the focused key, Shift+arrows extend a selection, Escape clears it.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { BOARD_H, BOARD_W, KEYS, UNIT_MM } from '../protocol/layout.ts';
import type { KeyDef } from '../protocol/layout.ts';
import type { RGB } from '../protocol/packets.ts';
import { cssRgb, luminance, rgbToHex } from '../lib/color.ts';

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
  /** Stops the animation loop on its current frame (the pause control for looping previews). */
  paused?: boolean;
  tool?: KeyboardTool;
  /** The paint colour, shown on the key under the pointer and on the cursor. */
  brushColor?: string;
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
const keyRect = (k: KeyDef): Rects => ({
  x: PAD + k.x * U + GAP / 2, y: PAD + k.y * U + GAP / 2, w: k.w * U - GAP, h: k.h * U - GAP,
});
const BY_LED = new Map(KEYS.map((k) => [k.led, k]));
/** The key under an SVG-space point (the gap between keys counts as the nearer key). */
const keyAtPoint = (x: number, y: number): number | null =>
  KEYS.find((k) => {
    const r = keyRect(k);
    return x >= r.x - GAP / 2 && x <= r.x + r.w + GAP / 2 && y >= r.y - GAP / 2 && y <= r.y + r.h + GAP / 2;
  })?.led ?? null;

// Arrow-key neighbours, worked out once from the geometry: left/right within a row, up/down to the key in the next
// row whose centre is closest.
const ROWS = [...new Set(KEYS.map((k) => k.row))].sort((a, b) => a - b).map((r) => KEYS.filter((k) => k.row === r).sort((a, b) => a.x - b.x));
const cx = (k: KeyDef) => k.x + k.w / 2;
const NEXT = new Map<number, { left: number; right: number; up: number; down: number }>();
ROWS.forEach((row, ri) => row.forEach((k, i) => {
  const near = (r?: KeyDef[]) => (r ? r.reduce((best, o) => (Math.abs(cx(o) - cx(k)) < Math.abs(cx(best) - cx(k)) ? o : best)).led : k.led);
  NEXT.set(k.led, { left: row[Math.max(0, i - 1)].led, right: row[Math.min(row.length - 1, i + 1)].led, up: near(ROWS[ri - 1]), down: near(ROWS[ri + 1]) });
}));

const brushCursor = (hex: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='22' height='22'><circle cx='11' cy='11' r='7.5' fill='${hex}' stroke='#fff' stroke-width='2'/><circle cx='11' cy='11' r='9.5' fill='none' stroke='#000' stroke-opacity='.55' stroke-width='1.2'/></svg>`)}") 11 11, crosshair`;

type Part = 'cap' | 'text' | 'sub' | 'glow';
interface CapProps {
  k: KeyDef; fill: string; inkColor: string;
  selected: boolean; focused: boolean; locked: boolean; legend?: string; mark: boolean;
  tabIndex?: number; role?: string; ariaLabel?: string; pressed?: boolean;
  register: (kind: Part, led: number, el: SVGElement | null) => void;
}

const KeyGlow = memo(function KeyGlow(p: { k: KeyDef; glow: string; glowOpacity: number; register: CapProps['register'] }) {
  const r = keyRect(p.k);
  return <rect ref={(el) => p.register('glow', p.k.led, el)} x={r.x + 3} y={r.y + 3} width={r.w - 6} height={r.h - 6} rx={8} fill={p.glow} opacity={p.glowOpacity} />;
});

const KeyCap = memo(function KeyCap(p: CapProps) {
  const { k } = p;
  const r = keyRect(k);
  const small = k.label.length > 3;
  return (
    <g
      data-led={k.led}
      className={`kb-key${p.selected ? ' is-selected' : ''}${p.focused ? ' is-focused' : ''}${p.locked ? ' is-locked' : ''}`}
      tabIndex={p.tabIndex}
      role={p.role}
      aria-label={p.ariaLabel}
      aria-pressed={p.pressed}
    >
      <rect ref={(el) => p.register('cap', k.led, el)} className="kb-cap" x={r.x} y={r.y} width={r.w} height={r.h} rx={9} fill={p.fill} />
      <rect className="kb-shine" x={r.x + 3} y={r.y + 2} width={r.w - 6} height={r.h - 8} rx={7} fill="url(#kb-shine)" pointerEvents="none" />
      <text ref={(el) => p.register('text', k.led, el)} x={r.x + 9} y={r.y + 22} fill={p.inkColor} className={`kb-label${small ? ' is-small' : ''}`} pointerEvents="none">
        {k.label}
      </text>
      {p.legend ? (
        <text ref={(el) => p.register('sub', k.led, el)} x={r.x + 9} y={r.y + r.h - 9} fill={p.inkColor} className="kb-legend" pointerEvents="none">
          {p.legend.length > Math.floor(r.w / 7.2) ? p.legend.slice(0, Math.max(3, Math.floor(r.w / 7.2) - 1)) + '…' : p.legend}
        </text>
      ) : k.sub ? (
        <text ref={(el) => p.register('sub', k.led, el)} x={r.x + 9} y={r.y + r.h - 10} fill={p.inkColor} className="kb-sub" pointerEvents="none">
          {k.sub}
        </text>
      ) : null}
      {p.mark && <circle cx={r.x + r.w - 9} cy={r.y + 9} r={3.5} className="kb-mark" pointerEvents="none" />}
      {(p.selected || p.focused) && <rect className="kb-ring" x={r.x - 2.5} y={r.y - 2.5} width={r.w + 5} height={r.h + 5} rx={11} pointerEvents="none" />}
    </g>
  );
});

export function Keyboard(p: KeyboardProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const els = useRef({ cap: new Map<number, SVGElement>(), text: new Map<number, SVGElement>(), sub: new Map<number, SVGElement>(), glow: new Map<number, SVGElement>() });
  const register = useCallback((kind: Part, led: number, el: SVGElement | null) => {
    const m = els.current[kind];
    if (el) m.set(led, el); else m.delete(led);
  }, []);
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [kbFocus, setKbFocus] = useState<number | null>(null);
  const [active, setActive] = useState<number>(KEYS[0].led);
  const stroke = useRef<{ active: boolean; last: number | null; start: { x: number; y: number } | null; pt: { x: number; y: number } | null; mods: boolean }>({ active: false, last: null, start: null, pt: null, mods: false });
  const sel = useMemo(() => new Set(p.selection ?? []), [p.selection]);
  const tool = p.tool ?? 'none';
  const interactive = !!(p.onPaint || p.onSelect || p.onPick || p.onFocusKey || p.onTap);

  // Animated mode: write fills directly. Paused: draw the current frame once and stop.
  const animRef = useRef(p.animate);
  animRef.current = p.animate;
  const animated = !!p.animate;
  const lastT = useRef(0);
  useEffect(() => {
    if (!animated) return;
    let raf = 0;
    const draw = (t: number) => {
      const f = animRef.current?.(t);
      if (!f) return;
      const { cap, glow, text, sub } = els.current;
      for (const k of KEYS) {
        const c = f.get(k.led);
        const fill = capFill(c);
        cap.get(k.led)?.setAttribute('fill', cssRgb(fill));
        const g = glow.get(k.led);
        g?.setAttribute('fill', c ? cssRgb(c) : 'transparent');
        g?.setAttribute('opacity', String(glowAlpha(c) * 0.9));
        const i = ink(fill);
        text.get(k.led)?.setAttribute('fill', i);
        sub.get(k.led)?.setAttribute('fill', i);
      }
    };
    if (p.paused) { draw(lastT.current || performance.now()); return; }
    const tick = (t: number) => { lastT.current = t; draw(t); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [animated, p.paused]);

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
    if (led !== null) setActive(led);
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
    if (!s.active) {
      if (tool === 'brush' || tool === 'erase' || tool === 'picker') {
        const to = toSvg(e);
        const led = keyAtPoint(to.x, to.y);
        if (led !== hover) setHover(led);
      }
      return;
    }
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
      if (s.last !== hover) setHover(s.last);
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

  /** Enter / Space on a focused key: what a click would do with the current tool. */
  const actOn = (led: number, shift: boolean) => {
    if (tool === 'brush' || tool === 'erase') {
      if (p.locked?.has(led)) return;
      p.onPaint?.([led], tool === 'erase');
      p.onStrokeEnd?.();
    } else if (tool === 'picker') p.onPick?.(led);
    else if (tool === 'select') p.onSelect?.([led], shift ? 'add' : 'toggle');
    else if (tool === 'focus') p.onFocusKey?.(led);
    else p.onTap?.(led);
  };

  const keyDown = (e: ReactKeyboardEvent<SVGSVGElement>) => {
    const led = Number((e.target as Element).closest('[data-led]')?.getAttribute('data-led') ?? NaN);
    if (Number.isNaN(led)) return;
    const dir = ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' } as const)[e.key as 'ArrowLeft'];
    if (dir) {
      e.preventDefault();
      const to = NEXT.get(led)?.[dir] ?? led;
      setActive(to);
      (svgRef.current?.querySelector(`[data-led="${to}"]`) as SVGGElement | null)?.focus();
      if (tool === 'select' && e.shiftKey) p.onSelect?.(sel.has(led) ? [to] : [led, to], 'add');
      if (tool === 'focus' && !e.shiftKey) p.onFocusKey?.(to);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      actOn(led, e.shiftKey);
    } else if (e.key === 'Escape') {
      p.onSelect?.([], 'replace');
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const row = ROWS.find((r) => r.some((k) => k.led === led))!;
      const to = (e.key === 'Home' ? row[0] : row[row.length - 1]).led;
      setActive(to);
      (svgRef.current?.querySelector(`[data-led="${to}"]`) as SVGGElement | null)?.focus();
    }
  };

  // The tab stop follows the focused key on the Keys page, then the first selected key.
  const tabStop = p.focus ?? (BY_LED.has(active) ? active : p.selection?.[0] ?? KEYS[0].led);
  const pressable = tool === 'select' || tool === 'focus';
  const hoverRect = hover !== null && BY_LED.has(hover) ? keyRect(BY_LED.get(hover)!) : null;
  const focusRect = kbFocus !== null && BY_LED.has(kbFocus) ? keyRect(BY_LED.get(kbFocus)!) : null;
  const cursor = tool === 'brush' && p.brushColor ? brushCursor(p.brushColor) : undefined;

  return (
    <div className={`keyboard tool-${tool}`}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${VW} ${VH}`}
        role={interactive ? 'group' : 'img'}
        aria-roledescription={interactive ? 'keyboard' : undefined}
        aria-label={p.label ?? 'Keyboard'}
        style={cursor ? { cursor } : undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={() => !stroke.current.active && setHover(null)}
        onKeyDown={interactive ? keyDown : undefined}
        onFocus={(e) => { const v = (e.target as Element).getAttribute('data-led'); if (v) { setKbFocus(Number(v)); setActive(Number(v)); } }}
        onBlur={() => setKbFocus(null)}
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
          <pattern id="kb-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="8" height="8" fill="rgb(0 0 0 / 0.35)" />
            <line x1="0" y1="0" x2="0" y2="8" stroke="rgb(255 255 255 / 0.55)" strokeWidth="3" />
          </pattern>
        </defs>
        <rect className="kb-case" x={4} y={4} width={VW - 8} height={VH - 8} rx={22} />
        <g filter="url(#kb-glow)" className="kb-glow-layer">
          {KEYS.map((k) => {
            const c = animated ? undefined : p.colors?.get(k.led);
            return <KeyGlow key={k.led} k={k} glow={c ? cssRgb(c) : 'transparent'} glowOpacity={glowAlpha(c) * 0.9} register={register} />;
          })}
        </g>
        {KEYS.map((k) => {
          const c = animated ? undefined : p.colors?.get(k.led);
          const fill = capFill(c);
          const legend = p.legends?.get(k.led);
          const selected = sel.has(k.led);
          return (
            <KeyCap
              key={k.led}
              k={k}
              fill={cssRgb(fill)}
              inkColor={ink(fill)}
              selected={selected}
              focused={p.focus === k.led}
              locked={!!p.locked?.has(k.led)}
              legend={legend}
              mark={!!p.marks?.has(k.led)}
              register={register}
              tabIndex={interactive ? (k.led === tabStop ? 0 : -1) : undefined}
              role={interactive ? 'button' : undefined}
              ariaLabel={interactive ? `${k.label}${k.sub ? ` ${k.sub}` : ''}${legend ? `, ${legend}` : ''}${c && (c.r || c.g || c.b) ? `, ${rgbToHex(c)}` : ', off'}${p.locked?.has(k.led) ? ', locked' : ''}` : undefined}
              pressed={interactive && pressable ? selected || p.focus === k.led : undefined}
            />
          );
        })}
        {hoverRect && (tool === 'brush' || tool === 'erase' || tool === 'picker') && !p.locked?.has(hover!) && (
          <g className={`kb-hover kb-hover-${tool}`} pointerEvents="none">
            {tool === 'brush' && p.brushColor && <rect x={hoverRect.x + 4} y={hoverRect.y + 4} width={hoverRect.w - 8} height={hoverRect.h - 8} rx={7} fill={p.brushColor} opacity={0.62} />}
            {tool === 'erase' && <rect x={hoverRect.x + 4} y={hoverRect.y + 4} width={hoverRect.w - 8} height={hoverRect.h - 8} rx={7} fill="url(#kb-hatch)" />}
            <rect className="kb-hover-ring" x={hoverRect.x - 1.5} y={hoverRect.y - 1.5} width={hoverRect.w + 3} height={hoverRect.h + 3} rx={10} />
          </g>
        )}
        {focusRect && <rect className="kb-focus-ring" x={focusRect.x - 4} y={focusRect.y - 4} width={focusRect.w + 8} height={focusRect.h + 8} rx={12} pointerEvents="none" />}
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
