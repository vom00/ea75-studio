// Live preview on the keyboard (04 20 frames). With `render`, frames come from a worker clock at `fps`, so the keyboard
// keeps animating while the tab is hidden; `push` sends one frame on demand. When the preview stops or the page
// unmounts, the keyboard is handed back to what it was last told to run.
import { useEffect, useRef, useState } from 'react';
import type { RGB } from '../protocol/packets.ts';
import { restoreActive } from './actions.ts';
import { device } from './device.ts';
import { startTicker } from './ticker.ts';

type Render = (tMs: number) => Map<number, RGB> | null;

export function useStream(opts: { render?: Render; fps?: number } = {}) {
  const [on, setOn] = useState(false);
  const onRef = useRef(false);
  const renderRef = useRef(opts.render);
  renderRef.current = opts.render;
  const fps = Math.max(1, Math.min(60, opts.fps ?? 20));
  const hasRender = !!opts.render;

  const set = (v: boolean) => {
    if (v === onRef.current) return;
    onRef.current = v;
    setOn(v);
    if (!v && device.connected) void restoreActive();
  };

  useEffect(() => () => {
    if (onRef.current) {
      onRef.current = false;
      if (device.connected) void restoreActive();
    }
  }, []);

  useEffect(() => {
    if (!on || !hasRender) return;
    return startTicker(1000 / fps, () => {
      if (!onRef.current || !device.connected) return;
      const f = renderRef.current?.(performance.now());
      if (f) device.pushFrame(f);
    });
  }, [on, fps, hasRender]);

  /** Sends one frame now, scaled by `scale` (0-1). */
  const push = (colors: Map<number, RGB>, scale = 1) => {
    if (!onRef.current || !device.connected) return;
    if (scale === 1) { device.pushFrame(colors); return; }
    const m = new Map<number, RGB>();
    for (const [k, c] of colors) m.set(k, { r: c.r * scale, g: c.g * scale, b: c.b * scale });
    device.pushFrame(m);
  };

  return { on, set, push };
}
