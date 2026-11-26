import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Button, Empty, IconButton, PageHead, Panel, Segmented, Slider, TextInput, Toggle } from '../components/ui.tsx';
import { Icon } from '../components/icons.tsx';
import { ColorPicker } from '../components/ColorPicker.tsx';
import { syncClock, uploadScreen } from '../lib/actions.ts';
import { okToSend } from '../components/firstSend.ts';
import { device, useDevice } from '../lib/device.ts';
import { LCD, blankFrame, buildBlob, clampDelay, decodeFile, exportGif, frameId, quantize565, screen, useScreen } from '../lib/lcd.ts';
import type { Fit, Frame } from '../lib/lcd.ts';
import { formatDuration, loopMs, maxRepeats, repeated, uploadPages, uploadSeconds } from '../lib/screenLoop.ts';
import { saveAnimation, setOnKeyboard } from '../lib/screenLibrary.ts';
import type { SavedAnim, SavedFrame } from '../lib/screenLibrary.ts';
import { ScreenLibrary } from '../components/ScreenLibrary.tsx';
import { editUi, useStore } from '../lib/store.ts';

// Kept for the session, like the frames themselves.
let rememberedRepeat = 1;
/** Name for the library: the last imported file, or the saved animation that was opened. */
let rememberedName = '';

type DrawTool = 'brush' | 'erase' | 'text';
const SIZES = { S: 2, M: 5, L: 10 } as const;
const ZOOM = 2;

function paintTo(canvas: HTMLCanvasElement | null, rgba: Uint8ClampedArray) {
  if (!canvas) return;
  const g = canvas.getContext('2d')!;
  g.putImageData(new ImageData(new Uint8ClampedArray(rgba), LCD.W, LCD.H), 0, 0);
}

function Thumb({ f, on, index, onClick }: { f: Frame; on: boolean; index: number; onClick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { paintTo(ref.current, f.rgba); }, [f.rgba]);
  return (
    <button type="button" className={`thumb${on ? ' is-on' : ''}`} onClick={onClick} aria-pressed={on} aria-label={`Frame ${index + 1}, ${f.delay} ms`}>
      <canvas ref={ref} width={LCD.W} height={LCD.H} />
      <span className="thumb-n mono">{index + 1}</span>{' '}
      <span className="thumb-d mono">{f.delay} ms</span>
    </button>
  );
}

export function ScreenPage() {
  const st = useScreen();
  const color = useStore((s) => s.ui.color);
  const { conn, busy } = useDevice();
  const connected = conn.kind === 'connected';
  const hasLcd = conn.kind === 'connected' && conn.hasLcd;
  const [tool, setTool] = useState<DrawTool>('brush');
  const [size, setSize] = useState<keyof typeof SIZES>('M');
  const [text, setText] = useState('Hello');
  const [fontSize, setFontSize] = useState(22);
  const [grid, setGrid] = useState(false);
  const [show565, setShow565] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [playIdx, setPlayIdx] = useState(0);
  const [loading, setLoading] = useState(false);
  const [repeat, setRepeat] = useState(rememberedRepeat);
  const [animName, setAnimName] = useState(rememberedName);
  const history = useRef<{ id: string; rgba: Uint8ClampedArray }[]>([]);
  const editor = useRef<HTMLCanvasElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const drawing = useRef<{ x: number; y: number } | null>(null);

  const frame = st.frames[st.current] as Frame | undefined;
  const room = LCD.MAX_FRAMES - st.frames.length;

  // Show the current frame in the editor.
  useEffect(() => { if (frame) paintTo(editor.current, frame.rgba); }, [frame?.id, frame?.rgba]);

  // Preview: the current frame (or playback) as the screen will show it.
  const shown = playing ? st.frames[playIdx % Math.max(1, st.frames.length)] : frame;
  const previewData = useMemo(() => (shown ? (show565 ? quantize565(shown.rgba, st.dither) : shown.rgba) : null), [shown, show565, st.dither]);
  useEffect(() => { if (previewData) paintTo(preview.current, previewData); }, [previewData]);
  useEffect(() => {
    if (!playing || st.frames.length === 0) return;
    const t = setTimeout(() => setPlayIdx((i) => (i + 1) % st.frames.length), st.frames[playIdx % st.frames.length]?.delay ?? 100);
    return () => clearTimeout(t);
  }, [playing, playIdx, st.frames]);

  const updateFrame = (id: string, patch: Partial<Frame>) => screen.set((s) => ({ frames: s.frames.map((f) => (f.id === id ? { ...f, ...patch } : f)) }));

  const importFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setLoading(true);
    // Into an empty editor, the file's name becomes the animation's name in the library.
    if (!st.frames.length) { rememberedName = files[0].name.replace(/\.[^.]+$/, '').slice(0, 40); setAnimName(rememberedName); }
    try {
      let added: Frame[] = [];
      for (const f of Array.from(files)) {
        if (room - added.length <= 0) break;
        added = added.concat(await decodeFile(f, st.fit, st.rotate, st.bg, room - added.length));
      }
      screen.set((s) => ({ frames: [...s.frames, ...added], current: s.frames.length }));
      device.log('ok', `Added ${added.length} frame${added.length === 1 ? '' : 's'}${added.length >= room ? ` (the screen holds ${LCD.MAX_FRAMES})` : ''}.`);
    } catch (e) {
      device.log('error', `Couldn't read that image: ${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  };

  // ---------------------------------------------------------------- drawing
  const pos = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * LCD.W, y: ((e.clientY - r.top) / r.height) * LCD.H };
  };
  const snapshot = () => {
    if (!frame) return;
    history.current.push({ id: frame.id, rgba: new Uint8ClampedArray(frame.rgba) });
    if (history.current.length > 40) history.current.shift();
  };
  const commit = () => {
    if (!frame || !editor.current) return;
    const data = editor.current.getContext('2d')!.getImageData(0, 0, LCD.W, LCD.H).data;
    updateFrame(frame.id, { rgba: data });
  };
  const line = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const g = editor.current!.getContext('2d')!;
    g.strokeStyle = tool === 'erase' ? st.bg : color;
    g.lineWidth = SIZES[size];
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.stroke();
  };
  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!frame) return;
    snapshot();
    const p = pos(e);
    if (tool === 'text') {
      const g = editor.current!.getContext('2d')!;
      g.fillStyle = color;
      g.font = `600 ${fontSize}px "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif`;
      g.textBaseline = 'middle';
      g.fillText(text, p.x, p.y);
      commit();
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = p;
    line(p, { x: p.x + 0.01, y: p.y });
  };
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const p = pos(e);
    line(drawing.current, p);
    drawing.current = p;
  };
  const up = () => { if (drawing.current) { drawing.current = null; commit(); } };
  const undoDraw = () => {
    const h = history.current.pop();
    if (h) updateFrame(h.id, { rgba: h.rgba });
  };

  // ---------------------------------------------------------------- frames
  const addBlank = () => screen.set((s) => ({ frames: [...s.frames, blankFrame(s.bg)], current: s.frames.length }));
  const duplicate = () => frame && screen.set((s) => {
    const f = { ...frame, id: frameId(), rgba: new Uint8ClampedArray(frame.rgba) };
    const frames = s.frames.slice();
    frames.splice(s.current + 1, 0, f);
    return { frames, current: s.current + 1 };
  });
  const remove = () => frame && screen.set((s) => ({ frames: s.frames.filter((f) => f.id !== frame.id) }));
  const shift = (d: number) => screen.set((s) => {
    const j = s.current + d;
    if (j < 0 || j >= s.frames.length) return {};
    const frames = s.frames.slice();
    [frames[s.current], frames[j]] = [frames[j], frames[s.current]];
    return { frames, current: j };
  });
  const clearFrame = () => { if (!frame) return; snapshot(); updateFrame(frame.id, { rgba: blankFrame(st.bg).rgba }); };

  // Short animations can be played several times per loop, so the screen's black moment at each restart comes less often.
  const repeatMax = maxRepeats(st.frames.length);
  const reps = Math.min(repeat, repeatMax);
  const sentFrames = reps > 1 ? repeated(st.frames, reps) : st.frames;
  const totalPages = uploadPages(sentFrames.length);
  const changeRepeat = (v: number) => { rememberedRepeat = v; setRepeat(v); };
  const demo = conn.kind === 'connected' && conn.demo;
  const keep = (uploaded: boolean) =>
    saveAnimation({ name: animName || `Animation ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`, frames: st.frames, repeat: reps, dither: st.dither, uploaded });
  const upload = async () => {
    try {
      if (!okToSend('screen')) return;
      const blob = buildBlob(sentFrames, st.dither);
      if (!(await uploadScreen(blob))) return;
      // Every upload goes in the list below, so it can go back on the keyboard later.
      const id = await keep(true);
      if (!demo) setOnKeyboard(id);
    } catch (e) {
      device.log('error', (e as Error).message);
    }
  };
  const openSaved = (frames: SavedFrame[], anim: SavedAnim) => {
    screen.set({ frames: frames.map((f) => ({ id: frameId(), rgba: new Uint8ClampedArray(f.rgba), delay: f.delay })), current: 0, dither: anim.dither });
    changeRepeat(anim.repeat);
    rememberedName = anim.name;
    setAnimName(anim.name);
    history.current = [];
    device.log('ok', `Opened "${anim.name}" in the editor.`);
  };
  const saveGif = () => {
    const bytes = exportGif(st.frames, st.dither);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/gif' }));
    a.download = `ea75-screen-${st.frames.length}f.gif`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="layout-2">
      <div className="col-main">
        <PageHead
          title="Screen"
          lead={`The ${LCD.W} × ${LCD.H} display above the arrows. Import a GIF or images, edit frames, then upload. Up to ${LCD.MAX_FRAMES} frames.`}
          actions={
            <>
              <Button onClick={() => syncClock()} disabled={!connected} icon={<Icon name="clock" size={16} />}>Sync clock</Button>
              <Button tone="primary" onClick={upload} disabled={!hasLcd || !st.frames.length || !!busy} icon={<Icon name="upload" size={16} />}>
                Upload to keyboard
              </Button>
            </>
          }
        />

        <div className="frames-strip" role="group" aria-label="Frames">
          {st.frames.map((f, i) => <Thumb key={f.id} f={f} index={i} on={i === st.current} onClick={() => screen.set({ current: i })} />)}
          <button type="button" className="thumb thumb-add" onClick={() => file.current?.click()} disabled={room <= 0 || loading}>
            <Icon name="image" size={22} />
            <span>{loading ? 'Reading…' : 'Import'}</span>
          </button>
          <button type="button" className="thumb thumb-add" onClick={addBlank} disabled={room <= 0}>
            <Icon name="plus" size={22} />
            <span>Blank</span>
          </button>
          <input ref={file} type="file" accept="image/gif,image/png,image/jpeg,image/webp,image/bmp" multiple hidden onChange={(e) => { void importFiles(e.target.files); e.target.value = ''; }} />
        </div>

        {frame ? (
          <div className="screen-work">
            <div className="screen-tools">
              <Segmented
                value={tool}
                onChange={setTool}
                name="Drawing tool"
                options={[
                  { value: 'brush', label: <><Icon name="brush" size={15} /> Brush</> },
                  { value: 'erase', label: <><Icon name="erase" size={15} /> Eraser</> },
                  { value: 'text', label: <><Icon name="text" size={15} /> Text</> },
                ]}
              />
              {tool !== 'text' ? (
                <Segmented value={size} onChange={setSize} name="Brush size" options={(['S', 'M', 'L'] as const).map((s) => ({ value: s, label: s, title: `${SIZES[s]} px` }))} />
              ) : (
                <div className="inline-form">
                  <TextInput value={text} onChange={setText} placeholder="Text to stamp" maxLength={40} />
                  <input className="input input-num" type="number" min={8} max={96} value={fontSize} aria-label="Font size" onChange={(e) => setFontSize(Number(e.target.value) || 22)} />
                </div>
              )}
              <IconButton label="Undo drawing" onClick={undoDraw}><Icon name="undo" /></IconButton>
              <IconButton label="Show pixel grid" onClick={() => setGrid(!grid)} active={grid}><Icon name="grid" /></IconButton>
              <IconButton label="Clear this frame" onClick={clearFrame}><Icon name="trash" /></IconButton>
            </div>
            <div className="screen-canvases">
              <figure className="lcd-edit" style={{ width: LCD.W * ZOOM, height: LCD.H * ZOOM }}>
                <canvas
                  ref={editor}
                  width={LCD.W}
                  height={LCD.H}
                  style={{ width: LCD.W * ZOOM, height: LCD.H * ZOOM, cursor: tool === 'text' ? 'text' : 'crosshair' }}
                  onPointerDown={down}
                  onPointerMove={move}
                  onPointerUp={up}
                  onPointerCancel={up}
                />
                {grid && <span className="lcd-grid" style={{ backgroundSize: `${ZOOM * 5}px ${ZOOM * 5}px` }} />}
                <figcaption className="sr-only">Frame {st.current + 1} editor</figcaption>
              </figure>
              <div className="lcd-preview">
                <div className="lcd-bezel">
                  <canvas ref={preview} width={LCD.W} height={LCD.H} />
                </div>
                <div className="btn-row">
                  <Button small onClick={() => { setPlayIdx(st.current); setPlaying(!playing); }} icon={<Icon name={playing ? 'stop' : 'play'} size={14} />}>
                    {playing ? 'Stop' : 'Play'}
                  </Button>
                  <Toggle label="As the screen shows it" checked={show565} onChange={setShow565} />
                </div>
              </div>
            </div>
            <div className="btn-row">
              <Button small tone="ghost" onClick={() => shift(-1)} disabled={st.current === 0} icon={<Icon name="up" size={14} />}>Move earlier</Button>
              <Button small tone="ghost" onClick={() => shift(1)} disabled={st.current >= st.frames.length - 1} icon={<Icon name="down" size={14} />}>Move later</Button>
              <Button small tone="ghost" onClick={duplicate} disabled={room <= 0} icon={<Icon name="copy" size={14} />}>Duplicate</Button>
              <Button small tone="danger" onClick={remove} icon={<Icon name="trash" size={14} />}>Delete frame</Button>
            </div>
          </div>
        ) : (
          <Empty>Import a GIF, PNG or JPG, or add a blank frame to draw on.</Empty>
        )}

        <ScreenLibrary
          editor={{ frames: st.frames, repeat: reps, dither: st.dither }}
          onSave={() => { void keep(false); }}
          onOpen={openSaved}
        />
      </div>

      <aside className="col-side">
        <Panel title="Timing">
          {frame ? (
            <>
              <Slider
                label={`Frame ${st.current + 1} shows for`}
                value={frame.delay}
                min={LCD.MIN_DELAY}
                max={LCD.MAX_DELAY}
                step={2}
                format={(v) => `${v} ms`}
                onChange={(v) => updateFrame(frame.id, { delay: clampDelay(v) })}
              />
              <Button small onClick={() => screen.set((s) => ({ frames: s.frames.map((f) => ({ ...f, delay: frame.delay })) }))}>
                Use {frame.delay} ms for all frames
              </Button>
            </>
          ) : <p className="hint">No frames yet.</p>}
          <p className="hint">The keyboard stores delays in 2 ms steps, {LCD.MIN_DELAY}–{LCD.MAX_DELAY} ms.</p>
        </Panel>
        <Panel title="Drawing color">
          <ColorPicker value={color} onChange={(hex) => editUi({ color: hex })} compact />
        </Panel>
        <Panel title="Import options">
          <Segmented<Fit>
            label="Fit"
            value={st.fit}
            onChange={(v) => screen.set({ fit: v })}
            options={[{ value: 'cover', label: 'Fill', title: 'Crop to fill the screen' }, { value: 'contain', label: 'Fit', title: 'Show the whole image' }, { value: 'stretch', label: 'Stretch' }]}
          />
          <Segmented
            label="Rotate"
            value={st.rotate}
            onChange={(v) => screen.set({ rotate: v })}
            options={[0, 90, 180, 270].map((r) => ({ value: r, label: `${r}°` }))}
          />
          <label className="color-input wide">
            <span>Background</span>
            <input type="color" value={st.bg} onChange={(e) => screen.set({ bg: e.target.value })} />
          </label>
          <Toggle label="Dither" hint="Smooths gradients on the 16-bit screen." checked={st.dither} onChange={(v) => screen.set({ dither: v })} />
        </Panel>
        <Panel title="Output">
          {st.frames.length > 0 && repeatMax > 1 && (
            <>
              <Slider label="Times per loop" value={reps} min={1} max={repeatMax} format={(v) => `${v}×`} onChange={changeRepeat} />
              <p className="hint">
                The keyboard's screen goes black for a moment each time the animation starts over. Playing it more times
                per loop makes that rarer: one loop now lasts {formatDuration(loopMs(sentFrames) / 1000)}.
              </p>
            </>
          )}
          <p className="hint">
            {sentFrames.length} frame{sentFrames.length === 1 ? '' : 's'} in {totalPages} pages of 4 KB, about {formatDuration(uploadSeconds(sentFrames.length))} to upload.
            {!hasLcd && connected ? ' The screen interface was not found on this connection.' : ''}
          </p>
          <Button onClick={saveGif} disabled={!st.frames.length} icon={<Icon name="download" size={16} />}>Export GIF</Button>
          <p className="hint">Uploading replaces the animation stored on the keyboard. The frames go out byte for byte as the maker's app sends them, so they show the same way up.</p>
        </Panel>
      </aside>
    </div>
  );
}
