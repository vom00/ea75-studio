import { useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Button, Empty, PageHead, Panel, TextInput } from '../components/ui.tsx';
import { Icon } from '../components/icons.tsx';
import { applyProfile } from '../lib/actions.ts';
import { okToSend } from '../components/firstSend.ts';
import { device, useDevice } from '../lib/device.ts';
import { ONBOARD } from '../lib/effects.ts';
import { editLib, getState, replaceDoc, uid, useStore } from '../lib/store.ts';
import type { Profile } from '../lib/store.ts';

const summary = (p: Profile) => {
  const d = p.doc;
  const parts = [
    p.active === 'perKey' ? `per-key (${Object.keys(d.perKey.colors).length} keys)` : ONBOARD.find((e) => e.mode === d.lighting.mode)?.name ?? 'lighting',
    `${Object.keys(d.keymap.top).length + Object.keys(d.keymap.fn).length} remaps`,
    `${d.macros.length} macros`,
  ];
  return parts.join(', ');
};

export function ProfilesPage() {
  const calm = useReducedMotion(); // reduced motion: fades only, no movement or size change
  const profiles = useStore((s) => s.lib.profiles);
  const { conn, busy } = useDevice();
  const connected = conn.kind === 'connected';
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const save = () => {
    const n = name.trim() || `Profile ${profiles.length + 1}`;
    const { doc, lib } = getState();
    editLib((l) => ({ ...l, profiles: [...l.profiles, { id: uid(), name: n, doc, savedAt: Date.now(), active: lib.active }] }));
    setName('');
    device.log('ok', `Saved profile "${n}".`);
  };
  const overwrite = (p: Profile) => {
    const { doc, lib } = getState();
    editLib((l) => ({ ...l, profiles: l.profiles.map((x) => (x.id === p.id ? { ...x, doc, savedAt: Date.now(), active: lib.active } : x)) }));
    device.log('ok', `Updated profile "${p.name}".`);
  };
  const load = (p: Profile) => { replaceDoc(p.doc); device.log('ok', `Loaded "${p.name}" into the editor (not sent).`); };
  const loadAndSend = async (p: Profile) => {
    if (!okToSend('settings', 'keymap', 'macros')) return;
    replaceDoc(p.doc);
    if (await applyProfile(getState().doc, p.active ?? 'lighting')) device.log('ok', `Sent profile "${p.name}" to the keyboard.`);
  };
  const exportOne = (p: Profile) => {
    const blob = new Blob([JSON.stringify({ app: 'ea75-studio', version: 1, library: { profiles: [p] } }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${p.name.replace(/[^\w-]+/g, '_')}.ea75.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const importFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const list: Profile[] = data?.app === 'ea75-studio' ? data.library?.profiles ?? [] : [];
      if (!list.length) throw new Error('No profiles in that file');
      editLib((l) => ({ ...l, profiles: [...l.profiles, ...list.map((p) => ({ ...p, id: uid() }))] }));
      device.log('ok', `Imported ${list.length} profile${list.length === 1 ? '' : 's'}.`);
    } catch (e) {
      device.log('error', `Import failed: ${(e as Error).message}`);
    }
  };

  return (
    <div className="layout-1">
      <PageHead
        title="Profiles"
        lead="Snapshots of everything: lighting, key mapping, macros and options. Profiles live in this app, as in the maker's app (it has no command to switch profiles on the keyboard), so loading one sends all of it again."
        actions={
          <>
            <Button onClick={() => file.current?.click()} icon={<Icon name="upload" size={16} />}>Import</Button>
            <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ''; }} />
          </>
        }
      />
      <Panel title="Save the current setup">
        <div className="inline-form">
          <TextInput value={name} onChange={setName} placeholder={`Profile ${profiles.length + 1}`} maxLength={40} onEnter={save} />
          <Button tone="primary" onClick={save} icon={<Icon name="save" size={16} />}>Save profile</Button>
        </div>
      </Panel>
      {profiles.length === 0 && <Empty>No profiles yet. Save one to switch setups in one click.</Empty>}
      <div className="profile-grid">
        <AnimatePresence initial={false}>
          {profiles.map((p) => (
            <motion.article key={p.id} className="profile" layout initial={calm ? { opacity: 0 } : { opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={calm ? { opacity: 0 } : { opacity: 0, scale: 0.98 }}>
              <header>
                {renaming === p.id ? (
                  <input
                    className="input"
                    autoFocus
                    defaultValue={p.name}
                    aria-label="Profile name"
                    onBlur={(e) => { const n = e.target.value.trim() || p.name; editLib((l) => ({ ...l, profiles: l.profiles.map((x) => (x.id === p.id ? { ...x, name: n } : x)) })); setRenaming(null); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                  />
                ) : (
                  <h3 onDoubleClick={() => setRenaming(p.id)} title="Double-click to rename">{p.name}</h3>
                )}
                <time className="hint">{new Date(p.savedAt).toLocaleString()}</time>
              </header>
              <p className="hint">{summary(p)}</p>
              <div className="btn-row">
                <Button small tone="primary" onClick={() => loadAndSend(p)} disabled={!connected || !!busy} icon={<Icon name="send" size={14} />}>Load and send</Button>
                <Button small onClick={() => load(p)}>Load</Button>
                <Button small tone="ghost" onClick={() => overwrite(p)}>Update</Button>
                <Button small tone="ghost" onClick={() => exportOne(p)}>Export</Button>
                <Button small tone="ghost" onClick={() => setRenaming(p.id)}>Rename</Button>
                <Button small tone="danger" onClick={() => editLib((l) => ({ ...l, profiles: l.profiles.filter((x) => x.id !== p.id) }))}>Delete</Button>
              </div>
            </motion.article>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
