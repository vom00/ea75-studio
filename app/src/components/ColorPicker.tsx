// HSV wheel + value slider, hex/RGB entry, screen eyedropper, recent colors and saved palettes.
import { useEffect, useId, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { hexToRgb, hsvToRgb, rgbToHex, rgbToHsv } from '../lib/color.ts';
import type { HSV } from '../lib/color.ts';
import { editLib, pushRecent, uid, useStore } from '../lib/store.ts';
import { IconButton } from './ui.tsx';
import { Icon } from './icons.tsx';

const SIZE = 196;
const RECENT_SLOTS = 8;

interface EyeDropperCtor { new (): { open(): Promise<{ sRGBHex: string }> } }
const EyeDropper = (globalThis as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;

export function ColorPicker(p: { value: string; onChange: (hex: string) => void; compact?: boolean }) {
  const calm = useReducedMotion(); // reduced motion: fades only, no movement or size change
  const [hsv, setHsv] = useState<HSV>(() => rgbToHsv(hexToRgb(p.value) ?? { r: 255, g: 255, b: 255 }));
  const [hexDraft, setHexDraft] = useState(p.value);
  const canvas = useRef<HTMLCanvasElement>(null);
  const recent = useStore((s) => s.lib.recent);
  const palettes = useStore((s) => s.lib.palettes);
  const [editing, setEditing] = useState<string | null>(null);
  const hexHelpId = useId();
  const hexBad = hexDraft.trim() !== '' && !hexToRgb(hexDraft) && hexDraft.toLowerCase() !== p.value.toLowerCase();

  // Follow outside changes without losing hue at s=0 / v=0.
  useEffect(() => {
    setHexDraft(p.value);
    if (rgbToHex(hsvToRgb(hsv)).toLowerCase() !== p.value.toLowerCase()) {
      const rgb = hexToRgb(p.value);
      if (rgb) {
        const n = rgbToHsv(rgb);
        setHsv((o) => ({ h: n.s === 0 || n.v === 0 ? o.h : n.h, s: n.v === 0 ? o.s : n.s, v: n.v }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.value]);

  // Draw the hue/saturation disc once, at full value. Shade is a black layer over it at opacity 1 - v, which is the
  // same color (HSV value scales R, G and B), so dragging the shade rail never redraws pixels.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const n = Math.round(SIZE * dpr);
    c.width = n; c.height = n;
    const g = c.getContext('2d')!;
    const img = g.createImageData(n, n);
    const r0 = n / 2;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const dx = x - r0 + 0.5, dy = y - r0 + 0.5;
        const d = Math.hypot(dx, dy);
        const i = (y * n + x) * 4;
        if (d > r0) continue;
        const h = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
        const rgb = hsvToRgb({ h, s: Math.min(1, d / r0), v: 1 });
        img.data[i] = rgb.r; img.data[i + 1] = rgb.g; img.data[i + 2] = rgb.b;
        img.data[i + 3] = d > r0 - 1 ? Math.round((r0 - d) * 255) : 255;
      }
    }
    g.putImageData(img, 0, 0);
  }, []);

  const emit = (n: HSV) => {
    setHsv(n);
    p.onChange(rgbToHex(hsvToRgb(n)));
  };

  const fromPointer = (e: ReactPointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const h = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    const s = Math.min(1, Math.hypot(dx, dy) / (r.width / 2));
    emit({ h, s, v: hsv.v === 0 ? 1 : hsv.v });
  };

  const commit = () => pushRecent(rgbToHex(hsvToRgb(hsv)));

  const pick = async () => {
    if (!EyeDropper) return;
    try {
      const { sRGBHex } = await new EyeDropper().open();
      p.onChange(sRGBHex);
      pushRecent(sRGBHex);
    } catch { /* cancelled */ }
  };

  const rgb = hexToRgb(p.value) ?? { r: 0, g: 0, b: 0 };
  const setChannel = (k: 'r' | 'g' | 'b', v: number) => {
    const n = { ...rgb, [k]: Math.max(0, Math.min(255, Math.round(v || 0))) };
    p.onChange(rgbToHex(n));
  };

  const markerAngle = (hsv.h * Math.PI) / 180;
  const mx = SIZE / 2 + Math.cos(markerAngle) * hsv.s * (SIZE / 2);
  const my = SIZE / 2 + Math.sin(markerAngle) * hsv.s * (SIZE / 2);
  const pure = rgbToHex(hsvToRgb({ ...hsv, v: 1 }));

  const addToPalette = (id: string) =>
    editLib((l) => ({ ...l, palettes: l.palettes.map((x) => (x.id === id && !x.colors.includes(p.value) ? { ...x, colors: [...x.colors, p.value].slice(0, 24) } : x)) }));
  const removeFromPalette = (id: string, c: string) =>
    editLib((l) => ({ ...l, palettes: l.palettes.map((x) => (x.id === id ? { ...x, colors: x.colors.filter((y) => y !== c) } : x)) }));
  const newPalette = () => {
    const id = uid();
    editLib((l) => ({ ...l, palettes: [...l.palettes, { id, name: `Palette ${l.palettes.length + 1}`, colors: [p.value] }] }));
    setEditing(id);
  };

  return (
    <div className={`picker${p.compact ? ' is-compact' : ''}`}>
      <div className="picker-top">
        <div
          className="wheel"
          style={{ width: SIZE, height: SIZE }}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); fromPointer(e); }}
          onPointerMove={(e) => { if (e.buttons & 1) fromPointer(e); }}
          onPointerUp={commit}
          role="slider"
          aria-label="Hue and saturation"
          aria-valuetext={`hue ${Math.round(hsv.h)}°, saturation ${Math.round(hsv.s * 100)}%`}
          tabIndex={0}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 10 : 2;
            if (e.key === 'ArrowLeft') emit({ ...hsv, h: (hsv.h - step + 360) % 360 });
            else if (e.key === 'ArrowRight') emit({ ...hsv, h: (hsv.h + step) % 360 });
            else if (e.key === 'ArrowUp') emit({ ...hsv, s: Math.min(1, hsv.s + step / 100) });
            else if (e.key === 'ArrowDown') emit({ ...hsv, s: Math.max(0, hsv.s - step / 100) });
            else return;
            e.preventDefault();
          }}
        >
          <canvas ref={canvas} style={{ width: SIZE, height: SIZE }} />
          <span className="wheel-shade" style={{ opacity: 1 - Math.max(0.12, hsv.v) }} aria-hidden />
          <span className="wheel-marker" style={{ left: mx, top: my, background: p.value }} />
        </div>
        <div className="value-rail">
          <input
            type="range"
            aria-label="Shade"
            title="Shade: how light or dark the color is"
            className="value-slider"
            min={0}
            max={100}
            value={Math.round(hsv.v * 100)}
            style={{ ['--top' as string]: pure }}
            onChange={(e) => emit({ ...hsv, v: Number(e.target.value) / 100 })}
            onPointerUp={commit}
          />
        </div>
      </div>

      <div className="picker-entry">
        <span className="swatch-lg" style={{ background: p.value }} />
        <input
          className={`input mono hex${hexBad ? ' is-invalid' : ''}`}
          aria-label="Hex color"
          aria-invalid={hexBad}
          aria-describedby={hexBad ? hexHelpId : undefined}
          value={hexDraft}
          spellCheck={false}
          onChange={(e) => {
            setHexDraft(e.target.value);
            const c = hexToRgb(e.target.value);
            if (c) p.onChange(rgbToHex(c));
          }}
          onBlur={() => { setHexDraft(p.value); commit(); }}
        />
        {(['r', 'g', 'b'] as const).map((k) => (
          <label key={k} className="chan">
            <span>{k.toUpperCase()}</span>
            <input className="input mono" type="number" min={0} max={255} value={rgb[k]} onChange={(e) => setChannel(k, Number(e.target.value))} onBlur={commit} />
          </label>
        ))}
        <IconButton label={EyeDropper ? 'Pick a color from the screen' : 'Eyedropper needs Chrome or Edge'} onClick={pick} disabled={!EyeDropper}>
          <Icon name="eyedropper" />
        </IconButton>
      </div>

      {hexBad && <p className="field-error" id={hexHelpId}>Use 6 hex digits, like #22d3ee.</p>}

      {/* Eight fixed slots, empty ones drawn as outlines, so the panel never moves when a color is added. */}
      <div className="swatch-block">
        <span className="field-label">Recent</span>
        <div className="swatches">
          {Array.from({ length: RECENT_SLOTS }, (_, i) => recent[i]).map((c, i) =>
            c ? (
              <button key={c} type="button" className={`swatch${c === p.value.toLowerCase() ? ' is-on' : ''}`} style={{ background: c }} title={c} aria-label={`Recent color ${c}`} onClick={() => p.onChange(c)} />
            ) : (
              <span key={`empty-${i}`} className="swatch is-empty" aria-hidden />
            ),
          )}
        </div>
      </div>

      <div className="swatch-block">
        <div className="field-row">
          <span className="field-label">Palettes</span>
          <button type="button" className="link-btn" onClick={newPalette}>New palette</button>
        </div>
        <AnimatePresence initial={false}>
          {palettes.map((pal) => (
            <motion.div key={pal.id} className="palette" layout initial={{ opacity: 0, y: calm ? 0 : -4 }} animate={{ opacity: 1, y: 0 }} exit={calm ? { opacity: 0 } : { opacity: 0, height: 0 }}>
              <div className="palette-head">
                {editing === pal.id ? (
                  <input
                    className="input input-sm"
                    autoFocus
                    defaultValue={pal.name}
                    aria-label="Palette name"
                    onBlur={(e) => {
                      const name = e.target.value.trim() || pal.name;
                      editLib((l) => ({ ...l, palettes: l.palettes.map((x) => (x.id === pal.id ? { ...x, name } : x)) }));
                      setEditing(null);
                    }}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                  />
                ) : (
                  <button type="button" className="palette-name" onDoubleClick={() => setEditing(pal.id)} title="Double-click to rename">{pal.name}</button>
                )}
                <div className="palette-tools">
                  <button type="button" className="link-btn" onClick={() => addToPalette(pal.id)} title="Add the current color">Add</button>
                  <button type="button" className="link-btn" onClick={() => setEditing(pal.id)}>Rename</button>
                  <button
                    type="button"
                    className="link-btn danger"
                    onClick={() => editLib((l) => ({ ...l, palettes: l.palettes.filter((x) => x.id !== pal.id) }))}
                    title="Delete palette"
                  >
                    Delete
                  </button>
                </div>
              </div>
              <div className="swatches">
                {pal.colors.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`swatch${c.toLowerCase() === p.value.toLowerCase() ? ' is-on' : ''}`}
                    style={{ background: c }}
                    title={`${c} (Delete key or right-click removes it)`}
                    aria-label={`${pal.name} color ${c}`}
                    onClick={() => { p.onChange(c); pushRecent(c); }}
                    onKeyDown={(e) => { if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeFromPalette(pal.id, c); } }}
                    onContextMenu={(e) => { e.preventDefault(); removeFromPalette(pal.id, c); }}
                  />
                ))}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
