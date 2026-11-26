// "Uploaded animations" on the Screen page: every animation sent to the keyboard, kept in this browser, so any of them
// can go back on the keyboard (it holds one at a time) or be opened in the editor again.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Panel } from './ui.tsx';
import { Icon } from './icons.tsx';
import { okToSend } from './firstSend.ts';
import { uploadScreen } from '../lib/actions.ts';
import { device, useDevice } from '../lib/device.ts';
import { buildBlob } from '../lib/lcdBlob.ts';
import { decodeFile, screen } from '../lib/lcd.ts';
import { repeated } from '../lib/screenLoop.ts';
import { PH, PW, deleteAnimation, fitFrames, saveAnimation, framesHash, loadFrames, loadLibrary, renameAnimation, setOnKeyboard, touchUploaded, useLibrary } from '../lib/screenLibrary.ts';
import type { SavedAnim, SavedFrame } from '../lib/screenLibrary.ts';

const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const when = (t: number) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function Preview({ anim, playing }: { anim: SavedAnim; playing: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [i, setI] = useState(0);
  const frame = anim.preview[playing ? i % anim.preview.length : 0];
  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (g && frame) g.putImageData(new ImageData(new Uint8ClampedArray(frame.rgba), PW, PH), 0, 0);
  }, [frame]);
  useEffect(() => {
    if (!playing || anim.preview.length < 2) { setI(0); return; }
    const t = setTimeout(() => setI((n) => n + 1), anim.preview[i % anim.preview.length].delay);
    return () => clearTimeout(t);
  }, [playing, i, anim.preview]);
  return <canvas ref={ref} width={PW} height={PH} className="anim-preview" aria-hidden="true" />;
}

function Card(p: {
  anim: SavedAnim; on: boolean; canUpload: boolean; demo: boolean; editorHash: string | null;
  onOpen: (frames: SavedFrame[], anim: SavedAnim) => void;
}) {
  const { anim } = p;
  const [name, setName] = useState(anim.name);
  const [hover, setHover] = useState(false);
  const [armed, setArmed] = useState<'delete' | 'open' | null>(null);
  useEffect(() => setName(anim.name), [anim.name]);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(null), 4000);
    return () => clearTimeout(t);
  }, [armed]);

  const put = async () => {
    if (!okToSend('screen')) return;
    const frames = await loadFrames(anim.id);
    if (!frames) { device.log('error', `"${anim.name}" has no frames stored any more.`); return; }
    try {
      const ok = await uploadScreen(buildBlob(repeated(frames, anim.repeat), anim.dither));
      if (!ok) return;
      await touchUploaded(anim.id);
      if (!p.demo) setOnKeyboard(anim.id);
    } catch (e) {
      device.log('error', (e as Error).message);
    }
  };
  const open = async () => {
    // Opening replaces the editor's frames: ask once unless they are already saved here.
    if (p.editorHash && armed !== 'open') { setArmed('open'); return; }
    setArmed(null);
    const frames = await loadFrames(anim.id);
    if (frames) p.onOpen(frames, anim);
  };
  const remove = () => {
    if (armed !== 'delete') { setArmed('delete'); return; }
    void deleteAnimation(anim.id);
  };

  const loop = anim.repeat > 1 ? `, ${anim.repeat}× per loop` : '';
  return (
    <li
      className={`anim-card${p.on ? ' is-on' : ''}`}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setHover(false); }}
    >
      <Preview anim={anim} playing={hover && !reduced()} />
      <div className="anim-body">
        <input
          className="anim-name"
          value={name}
          maxLength={40}
          aria-label="Animation name"
          onChange={(e) => setName(e.target.value)}
          onBlur={() => { if (name.trim()) void renameAnimation(anim.id, name); else setName(anim.name); }}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setName(anim.name); e.currentTarget.blur(); } }}
        />
        <p className="anim-meta">{anim.frameCount} {anim.frameCount === 1 ? 'frame' : 'frames'}{loop}</p>
        <p className="anim-meta">{anim.uploadedAt ? `Uploaded ${when(anim.uploadedAt)}` : 'Not uploaded yet'}</p>
        {p.on && <p className="anim-on"><Icon name="check" size={14} /> On the keyboard</p>}
        <div className="anim-actions">
          <Button small tone="primary" onClick={() => void put()} disabled={!p.canUpload} icon={<Icon name="upload" size={14} />}>
            {p.on ? 'Upload again' : 'Put on keyboard'}
          </Button>
          <Button small tone="ghost" onClick={() => void open()}>{armed === 'open' ? 'Replace editor frames?' : 'Open in editor'}</Button>
          <Button small tone={armed === 'delete' ? 'danger' : 'ghost'} onClick={remove} title="Delete from this list (the keyboard is not changed)">
            {armed === 'delete' ? 'Delete for good?' : 'Delete'}
          </Button>
        </div>
      </div>
    </li>
  );
}

export function ScreenLibrary(p: {
  /** The editor's frames now, to save them without uploading. */
  editor: { frames: readonly SavedFrame[]; repeat: number; dither: boolean };
  onSave: () => void;
  onOpen: (frames: SavedFrame[], anim: SavedAnim) => void;
}) {
  const lib = useLibrary();
  const { conn, busy } = useDevice();
  const canUpload = conn.kind === 'connected' && conn.hasLcd && !busy;
  const fileRef = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState<string | null>(null);
  useEffect(() => { void loadLibrary(); }, []);

  // Each file becomes its own entry, named after the file. Nothing goes to the keyboard.
  const addFiles = async (files: FileList | null) => {
    const list = Array.from(files ?? []);
    if (!list.length || adding) return;
    const { fit, rotate, bg, dither } = screen.get();
    let added = 0;
    try {
      for (const [n, f] of list.entries()) {
        setAdding(`Adding ${n + 1} of ${list.length}`);
        try {
          const all = await decodeFile(f, fit, rotate, bg, 2000);
          if (!all.length) continue;
          const frames = fitFrames(all);
          await saveAnimation({ name: f.name.replace(/\.[^.]+$/, '').slice(0, 40), frames, repeat: 1, dither, uploaded: false });
          added++;
          if (all.length > frames.length) device.log('info', `"${f.name}" had ${all.length} frames; kept ${frames.length} evenly spaced so it still plays in full.`);
        } catch (e) {
          device.log('error', `Couldn't read "${f.name}": ${(e as Error).message}`);
        }
      }
      device.log('ok', `Added ${added} animation${added === 1 ? '' : 's'} to the list.`);
    } finally {
      setAdding(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  // Every pixel is hashed, so only when the frames or the repeat change, not on every render.
  const editorHash = useMemo(() => (p.editor.frames.length ? framesHash(p.editor.frames, p.editor.repeat) : null), [p.editor.frames, p.editor.repeat]);
  const editorSaved = !!editorHash && lib.list.some((a) => a.hash === editorHash && a.dither === p.editor.dither);

  return (
    <Panel
      title="Uploaded animations"
      className="screen-library"
      actions={
        <>
        <input ref={fileRef} type="file" accept="image/gif,image/png,image/webp,image/jpeg" multiple hidden onChange={(e) => void addFiles(e.target.files)} />
        <Button small onClick={() => fileRef.current?.click()} disabled={!!adding} icon={<Icon name="plus" size={14} />} title="Add GIFs or images to this list without uploading them">
          {adding ?? 'Add GIFs'}
        </Button>
        <Button small onClick={p.onSave} disabled={!p.editor.frames.length || editorSaved} icon={<Icon name="save" size={14} />} title="Keep the editor's animation in this list without uploading it">
          {editorSaved ? 'Editor frames saved' : 'Save editor frames'}
        </Button>
        </>
      }
    >
      <p className="hint">
        The keyboard holds one animation at a time. Each one you upload is kept here, in this browser, so you can put it
        back on the keyboard later.
      </p>
      {lib.loaded && lib.list.length === 0 ? (
        <div className="empty"><span>Nothing uploaded yet. Upload an animation, or save the editor's frames, and it shows up here.</span></div>
      ) : (
        <ul className="anim-list">
          {lib.list.map((a) => (
            <Card key={a.id} anim={a} on={a.id === lib.onKeyboard} canUpload={canUpload} demo={conn.kind === 'connected' && conn.demo} editorHash={editorSaved ? null : editorHash} onOpen={p.onOpen} />
          ))}
        </ul>
      )}
    </Panel>
  );
}
