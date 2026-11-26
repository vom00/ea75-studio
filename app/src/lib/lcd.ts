// Screen (TFT) animation: import, edit state and GIF export.
// The upload encoding itself (header, RGB565, pages) is in lcdBlob.ts.
import { useSyncExternalStore } from 'react';
import { GIFEncoder, applyPalette, quantize } from 'gifenc';
import { LCD, clampDelay, quantize565 } from './lcdBlob.ts';
export * from './lcdBlob.ts';

export interface Frame { id: string; rgba: Uint8ClampedArray; delay: number }
export type Fit = 'contain' | 'cover' | 'stretch';

let seq = 0;
export const frameId = () => `f${Date.now().toString(36)}${(seq++).toString(36)}`;

export function blankFrame(color = '#000000', delay: number = LCD.DEFAULT_DELAY): Frame {
  const c = document.createElement('canvas');
  c.width = LCD.W; c.height = LCD.H;
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.fillRect(0, 0, LCD.W, LCD.H);
  return { id: frameId(), rgba: g.getImageData(0, 0, LCD.W, LCD.H).data, delay };
}

/** Draws any image into a 135x240 frame. `rotate` is applied before fitting (degrees, multiples of 90). */
export function rasterize(src: CanvasImageSource, sw: number, sh: number, fit: Fit, rotate: number, bg: string): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = LCD.W; c.height = LCD.H;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = bg;
  g.fillRect(0, 0, LCD.W, LCD.H);
  const quarter = ((rotate / 90) % 4 + 4) % 4;
  const rw = quarter % 2 ? sh : sw, rh = quarter % 2 ? sw : sh;
  let dw = LCD.W, dh = LCD.H;
  if (fit !== 'stretch') {
    const k = fit === 'contain' ? Math.min(LCD.W / rw, LCD.H / rh) : Math.max(LCD.W / rw, LCD.H / rh);
    dw = rw * k; dh = rh * k;
  }
  g.imageSmoothingQuality = 'high';
  g.save();
  g.translate(LCD.W / 2, LCD.H / 2);
  g.rotate((quarter * Math.PI) / 2);
  const [bw, bh] = quarter % 2 ? [dh, dw] : [dw, dh];
  g.drawImage(src, -bw / 2, -bh / 2, bw, bh);
  g.restore();
  return g.getImageData(0, 0, LCD.W, LCD.H).data;
}

/** Decodes a GIF/APNG/WebP (all frames, via ImageDecoder when available) or a still image into frames. */
export async function decodeFile(file: File, fit: Fit, rotate: number, bg: string, room: number): Promise<Frame[]> {
  const out: Frame[] = [];
  const animated = /gif|png|webp/i.test(file.type);
  const Decoder = (globalThis as unknown as { ImageDecoder?: ImageDecoderCtor }).ImageDecoder;
  if (animated && Decoder) {
    const dec = new Decoder({ data: await file.arrayBuffer(), type: file.type });
    await dec.tracks.ready;
    const count = dec.tracks.selectedTrack?.frameCount ?? 1;
    for (let i = 0; i < count && out.length < room; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      const ms = image.duration ? image.duration / 1000 : LCD.DEFAULT_DELAY;
      out.push({ id: frameId(), rgba: rasterize(image, image.displayWidth, image.displayHeight, fit, rotate, bg), delay: clampDelay(ms) });
      image.close();
    }
    dec.close();
    return out;
  }
  const bmp = await createImageBitmap(file);
  out.push({ id: frameId(), rgba: rasterize(bmp, bmp.width, bmp.height, fit, rotate, bg), delay: LCD.DEFAULT_DELAY });
  bmp.close();
  return out;
}

// WebCodecs ImageDecoder (Chrome/Edge). Declared locally: not every TypeScript DOM lib ships it.
interface ImageDecoderCtor {
  new (init: { data: ArrayBuffer; type: string }): {
    tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } | null };
    decode(o: { frameIndex: number }): Promise<{ image: VideoFrame }>;
    close(): void;
  };
}

/** Animated GIF of the frames as the screen will show them (565 levels). */
export function exportGif(frames: readonly Frame[], dither: boolean): Uint8Array {
  const gif = GIFEncoder();
  for (const f of frames) {
    const shown = quantize565(f.rgba, dither);
    const palette = quantize(shown, 256);
    gif.writeFrame(applyPalette(shown, palette), LCD.W, LCD.H, { palette, delay: f.delay });
  }
  gif.finish();
  return gif.bytes();
}

// ------------------------------------------------------------------ editor state (kept in memory across tab switches)

export interface ScreenState { frames: Frame[]; current: number; dither: boolean; fit: Fit; rotate: number; bg: string }
let state: ScreenState = { frames: [], current: 0, dither: true, fit: 'cover', rotate: 0, bg: '#000000' };
const listeners = new Set<() => void>();
export const screen = {
  get: () => state,
  set(p: Partial<ScreenState> | ((s: ScreenState) => Partial<ScreenState>)) {
    state = { ...state, ...(typeof p === 'function' ? p(state) : p) };
    if (state.current >= state.frames.length) state = { ...state, current: Math.max(0, state.frames.length - 1) };
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
};
export const useScreen = () => useSyncExternalStore(screen.subscribe, screen.get, screen.get);
