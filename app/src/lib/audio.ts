// Music mode: capture audio in the browser, analyse it, and turn it into key colors (streamed with 04 20 frames).
// The official app taps Windows loopback audio; a web page can't, so the user shares a tab or screen with audio
// ("Share system audio") or picks a microphone.
import { KEYS } from '../protocol/layout.ts';
import type { RGB } from '../protocol/packets.ts';
import { BLACK, hexToRgb, hueColor, sampleGradient, scale } from './color.ts';
import type { MusicConfig } from './store.ts';

export type AudioSource = 'system' | 'mic';

class AudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private freq = new Uint8Array(0);
  private wave = new Float32Array(0);
  private smooth = new Float32Array(0);
  private lastBands = 0;
  source: AudioSource | null = null;
  onEnded: (() => void) | null = null;

  get running() { return !!this.analyser; }

  async start(source: AudioSource) {
    this.stop();
    let stream: MediaStream;
    if (source === 'system') {
      // Chrome needs a video track to offer "share audio"; it is dropped right away.
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } as MediaTrackConstraints });
      stream.getVideoTracks().forEach((t) => t.stop());
      if (stream.getAudioTracks().length === 0) {
        throw new Error('No audio was shared. Pick a tab or the entire screen and turn on "Share audio".');
      }
    } else {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    }
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.6;
    ctx.createMediaStreamSource(stream).connect(analyser);
    stream.getAudioTracks()[0]?.addEventListener('ended', () => { this.stop(); this.onEnded?.(); });
    this.ctx = ctx;
    this.analyser = analyser;
    this.stream = stream;
    this.source = source;
    this.freq = new Uint8Array(analyser.frequencyBinCount);
    this.wave = new Float32Array(analyser.fftSize);
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();
    this.ctx = null;
    this.analyser = null;
    this.stream = null;
    this.source = null;
  }

  /** `n` log-spaced bands, 40 Hz to 16 kHz, each 0-1. */
  bands(n: number): Float32Array {
    const out = new Float32Array(n);
    if (!this.analyser || !this.ctx) return out;
    this.analyser.getByteFrequencyData(this.freq);
    const nyquist = this.ctx.sampleRate / 2;
    const bin = (hz: number) => Math.min(this.freq.length - 1, Math.max(0, Math.round((hz / nyquist) * this.freq.length)));
    if (this.smooth.length !== n) this.smooth = new Float32Array(n);
    // The preview and the keyboard both read bands, at different rates, so the release is timed, not per call.
    const now = performance.now();
    const keep = Math.exp(-Math.min(1000, now - this.lastBands) / 110);
    this.lastBands = now;
    for (let i = 0; i < n; i++) {
      const lo = 40 * (16000 / 40) ** (i / n), hi = 40 * (16000 / 40) ** ((i + 1) / n);
      let m = 0;
      for (let b = bin(lo); b <= Math.max(bin(lo), bin(hi)); b++) m = Math.max(m, this.freq[b]);
      const v = m / 255;
      // Fast attack, slow release, so bars fall smoothly.
      this.smooth[i] = v > this.smooth[i] ? v : v + (this.smooth[i] - v) * keep;
      out[i] = this.smooth[i];
    }
    return out;
  }

  /** RMS loudness, roughly 0-1. */
  level(): number {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.wave);
    let s = 0;
    for (const v of this.wave) s += v * v;
    return Math.min(1, Math.sqrt(s / this.wave.length) * 3);
  }
}

export const audio = new AudioEngine();

// ------------------------------------------------------------------ music -> colors

const W = Math.max(...KEYS.map((k) => k.x + k.w));
const ROWS = 6;
const CX = W / 2, CY = 3.2;
const MAX_D = Math.hypot(CX, CY * 1.6);

function schemeColor(cfg: MusicConfig, height: number, xFrac: number, tMs: number): RGB {
  switch (cfg.scheme) {
    case 'gyr': return height < 0.5 ? { r: 40, g: 220, b: 60 } : height < 0.8 ? { r: 255, g: 200, b: 0 } : { r: 255, g: 40, b: 30 };
    case 'rainbow': return hueColor(xFrac * 300);
    case 'reverseRainbow': return hueColor(300 - xFrac * 300);
    case 'gradient': return sampleGradient(cfg.gradient, height);
    case 'cycle': return hueColor(tMs / 25 + xFrac * 120);
    case 'solid': return hexToRgb(cfg.solid) ?? BLACK;
  }
}

function background(cfg: MusicConfig, tMs: number): RGB {
  if (cfg.background === 'off') return BLACK;
  const base = scale(hexToRgb(cfg.bgColor) ?? BLACK, cfg.bgBrightness / 100);
  return cfg.background === 'static' ? base : scale(base, (Math.sin(tMs / 700) + 1) / 2);
}

export function renderMusic(cfg: MusicConfig, bands: Float32Array, level: number, tMs: number): Map<number, RGB> {
  const out = new Map<number, RGB>();
  const bg = background(cfg, tMs);
  for (const k of KEYS) {
    const cx = k.x + k.w / 2, cy = k.y + k.h / 2;
    const xFrac = cx / W;
    let lit = false, height = 0;
    if (cfg.mode === 'rhythm') {
      const v = Math.min(1, (bands[Math.min(bands.length - 1, Math.floor(xFrac * bands.length))] ?? 0) * cfg.sensitivity);
      height = (ROWS - k.row - 0.5) / ROWS; // bottom row first
      lit = v >= height;
    } else {
      const d = Math.hypot(cx - CX, (cy - CY) * 1.6) / MAX_D;
      height = d;
      lit = d <= Math.min(1, level * cfg.sensitivity * 1.4);
    }
    out.set(k.led, lit ? schemeColor(cfg, height, xFrac, tMs) : bg);
  }
  return out;
}

/** A quiet idle pattern, so the preview isn't blank before audio starts. */
export function idleBands(n: number, tMs: number): Float32Array {
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) b[i] = 0.45 + 0.4 * Math.sin(tMs / 400 + i * 0.7) * Math.sin(tMs / 1300 + i * 0.23);
  return b;
}
