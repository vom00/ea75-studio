import { useEffect, useRef, useState } from 'react';
import { Keyboard } from '../components/Keyboard.tsx';
import { Button, PageHead, Panel, Segmented, Select, Slider, Toggle } from '../components/ui.tsx';
import { Icon } from '../components/icons.tsx';
import { audio, idleBands, renderMusic } from '../lib/audio.ts';
import type { AudioSource } from '../lib/audio.ts';
import { device, useDevice } from '../lib/device.ts';
import { editDoc, useStore } from '../lib/store.ts';
import type { MusicConfig } from '../lib/store.ts';
import { useStream } from '../lib/useStream.ts';

const BANDS = 16;
const SCHEMES: { value: MusicConfig['scheme']; label: string }[] = [
  { value: 'gyr', label: 'Green · yellow · red' },
  { value: 'rainbow', label: 'Rainbow' },
  { value: 'reverseRainbow', label: 'Reverse rainbow' },
  { value: 'gradient', label: 'Gradient' },
  { value: 'cycle', label: 'Spectrum cycle' },
  { value: 'solid', label: 'Single color' },
];

export function MusicPage() {
  const cfg = useStore((s) => s.doc.music);
  const { conn } = useDevice();
  const connected = conn.kind === 'connected';
  const [source, setSource] = useState<AudioSource | null>(audio.source);
  const [error, setError] = useState<string | null>(null);
  const meter = useRef<HTMLDivElement>(null);

  const set = (patch: Partial<MusicConfig>, group?: string) => editDoc((d) => ({ ...d, music: { ...d.music, ...patch } }), group);

  useEffect(() => {
    audio.onEnded = () => setSource(null);
    return () => { audio.onEnded = null; audio.stop(); };
  }, []);

  const start = async (s: AudioSource) => {
    setError(null);
    try {
      await audio.start(s);
      setSource(s);
      device.log('ok', s === 'system' ? 'Listening to shared audio.' : 'Listening to the microphone.');
    } catch (e) {
      const msg = (e as Error).name === 'NotAllowedError' ? 'Permission was declined.' : (e as Error).message;
      setError(msg);
    }
  };
  const stop = () => { audio.stop(); setSource(null); };

  const frame = (t: number) => {
    const bands = audio.running ? audio.bands(BANDS) : idleBands(BANDS, t);
    const level = audio.running ? audio.level() : 0.35 + 0.2 * Math.sin(t / 500);
    if (meter.current) meter.current.style.setProperty('--level', String(Math.min(1, level)));
    return renderMusic(cfg, bands, level, t);
  };
  const stream = useStream({ render: frame, fps: cfg.fps });

  return (
    <div className="layout-2">
      <div className="col-main">
        <PageHead
          title="Music"
          lead="Turns what your computer is playing into light. It runs only while this page is open."
          actions={<Toggle label={stream.on ? 'Running on keyboard' : 'Run on keyboard'} checked={stream.on} onChange={stream.set} disabled={!connected} />}
        />
        <div className="stage">
          <Keyboard animate={frame} tool="none" label="Music visualizer preview" />
          {!source && <p className="stage-note">Idle preview. Pick an audio source to drive it with real sound.</p>}
        </div>
        <Panel title="Audio source">
          <div className="source-row">
            <Button tone={source === 'system' ? 'primary' : 'default'} onClick={() => start('system')} icon={<Icon name="speaker" size={16} />}>
              Share system audio
            </Button>
            <Button tone={source === 'mic' ? 'primary' : 'default'} onClick={() => start('mic')} icon={<Icon name="mic" size={16} />}>
              Use microphone
            </Button>
            {source && <Button tone="ghost" onClick={stop} icon={<Icon name="stop" size={14} />}>Stop listening</Button>}
            <div className="meter" ref={meter} aria-hidden><span /></div>
          </div>
          {error && <p className="hint err">{error}</p>}
          <p className="hint">
            A web page can't read the Windows output directly. For system audio, choose a browser tab or <b>Entire screen</b> in the share dialog
            and turn on <b>Share system audio</b>. The video is dropped right away.
          </p>
        </Panel>
      </div>

      <aside className="col-side">
        <Panel title="Effect">
          <Segmented
            label="Mode"
            value={cfg.mode}
            onChange={(v) => set({ mode: v })}
            options={[{ value: 'rhythm', label: 'Rhythm', title: 'Spectrum bars across the key columns' }, { value: 'amplitude', label: 'Amplitude', title: 'Loudness spreads from the center' }]}
          />
          <Select label="Colors" value={cfg.scheme} onChange={(v) => set({ scheme: v })} options={SCHEMES} />
          {cfg.scheme === 'solid' && (
            <label className="color-input wide">
              <span>Color</span>
              <input type="color" value={cfg.solid} onChange={(e) => set({ solid: e.target.value }, 'mu-solid')} />
            </label>
          )}
          {cfg.scheme === 'gradient' && (
            <div className="color-inputs">
              {cfg.gradient.map((g, i) => (
                <label key={i} className="color-input" title={i === 0 ? 'Low' : 'High'}>
                  <input
                    type="color"
                    value={g.color}
                    onChange={(e) => set({ gradient: cfg.gradient.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)) }, `mu-g${i}`)}
                  />
                </label>
              ))}
              <span className="hint">low → high</span>
            </div>
          )}
          <Slider label="Sensitivity" value={cfg.sensitivity} min={0.25} max={4} step={0.05} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => set({ sensitivity: v }, 'mu-sens')} />
        </Panel>
        <Panel title="Background">
          <Segmented
            value={cfg.background}
            onChange={(v) => set({ background: v })}
            options={[{ value: 'off', label: 'Off' }, { value: 'static', label: 'Static' }, { value: 'breath', label: 'Breathing' }]}
            name="Background"
          />
          {cfg.background !== 'off' && (
            <>
              <label className="color-input wide">
                <span>Background color</span>
                <input type="color" value={cfg.bgColor} onChange={(e) => set({ bgColor: e.target.value }, 'mu-bg')} />
              </label>
              <Slider label="Background brightness" value={cfg.bgBrightness} min={0} max={100} format={(v) => `${v}%`} onChange={(v) => set({ bgBrightness: v }, 'mu-bgb')} />
            </>
          )}
        </Panel>
        <Panel title="Output">
          <Slider label="Frames per second" value={cfg.fps} min={5} max={20} onChange={(v) => set({ fps: v }, 'mu-fps')} />
        </Panel>
      </aside>
    </div>
  );
}
