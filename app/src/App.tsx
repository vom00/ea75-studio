import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { device, useDevice } from './lib/device.ts';
import type { ConnState } from './lib/device.ts';
import { editUi, exportAll, importAll, redo, undo, useStore } from './lib/store.ts';
import type { Tab } from './lib/store.ts';
import { hits, ledForCode } from './lib/effects.ts';
import { Icon } from './components/icons.tsx';
import { IconButton } from './components/ui.tsx';
import { LightingPage } from './pages/LightingPage.tsx';
import { PerKeyPage } from './pages/PerKeyPage.tsx';
import { LivePage } from './pages/LivePage.tsx';
import { MusicPage } from './pages/MusicPage.tsx';
import { ScreenPage } from './pages/ScreenPage.tsx';
import { KeysPage } from './pages/KeysPage.tsx';
import { MacrosPage } from './pages/MacrosPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { ProfilesPage } from './pages/ProfilesPage.tsx';

const NAV: { id: Tab; label: string; icon: string; group: string }[] = [
  { id: 'lighting', label: 'Effects', icon: 'lighting', group: 'Lighting' },
  { id: 'perkey', label: 'Per-key colors', icon: 'perkey', group: 'Lighting' },
  { id: 'live', label: 'Real-time', icon: 'live', group: 'Lighting' },
  { id: 'music', label: 'Music', icon: 'music', group: 'Lighting' },
  { id: 'screen', label: 'Screen', icon: 'screen', group: 'Keyboard' },
  { id: 'keys', label: 'Key mapping', icon: 'keys', group: 'Keyboard' },
  { id: 'macros', label: 'Macros', icon: 'macros', group: 'Keyboard' },
  { id: 'settings', label: 'Settings', icon: 'settings', group: 'Keyboard' },
  { id: 'profiles', label: 'Profiles', icon: 'profiles', group: 'Library' },
];

const PAGES: Record<Tab, () => React.JSX.Element> = {
  lighting: LightingPage, perkey: PerKeyPage, live: LivePage, music: MusicPage, screen: ScreenPage,
  keys: KeysPage, macros: MacrosPage, settings: SettingsPage, profiles: ProfilesPage,
};

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
};

export function App() {
  const calm = useReducedMotion(); // reduced motion: fades only, no movement or size change
  const tab = useStore((s) => s.ui.tab);
  const Page = PAGES[tab] ?? LightingPage;

  useEffect(() => { void device.autoConnect(); }, []);

  // Global shortcuts, and key presses feed the reactive effect previews.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const led = ledForCode(e.code);
      if (led !== undefined) hits.set(led, performance.now());
      if (typing(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', onKey);
    const prune = setInterval(() => {
      const now = performance.now();
      for (const [k, t] of hits) if (now - t > 4000) hits.delete(k);
    }, 2000);
    return () => { window.removeEventListener('keydown', onKey); clearInterval(prune); };
  }, []);

  return (
    <div className="app">
      <a className="skip" href="#main">Skip to content</a>
      <TopBar />
      <Sidebar tab={tab} />
      <main className="main" id="main">
        <ConnBanner />
        <AnimatePresence mode="wait" initial={false} onExitComplete={() => document.getElementById('main')?.scrollTo(0, 0)}>
          <motion.div
            key={tab}
            className="page"
            initial={{ opacity: 0, y: calm ? 0 : 8 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.24, ease: [0.16, 1, 0.3, 1] } }}
            exit={{ opacity: 0, transition: { duration: 0.17, ease: [0.16, 1, 0.3, 1] } }}
          >
            <Page />
          </motion.div>
        </AnimatePresence>
      </main>
      <Toasts />
    </div>
  );
}

function connLabel(c: ConnState): { text: string; tone: 'ok' | 'warn' | 'err' | 'muted' | 'accent'; icon: string } {
  switch (c.kind) {
    case 'unsupported': return { text: 'WebHID not available', tone: 'err', icon: 'warn' };
    case 'disconnected': return { text: 'Not connected', tone: 'muted', icon: 'usb' };
    case 'connecting': return { text: 'Connecting…', tone: 'accent', icon: 'usb' };
    case 'connected': return c.demo ? { text: 'Demo keyboard', tone: 'accent', icon: 'keyboard' } : { text: `${c.product} on USB`, tone: 'ok', icon: 'usb' };
    case 'wireless': return { text: '2.4G receiver only', tone: 'warn', icon: 'wireless' };
    case 'error': return { text: 'Connection problem', tone: 'err', icon: 'warn' };
  }
}

function TopBar() {
  const dev = useDevice();
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const file = useRef<HTMLInputElement>(null);
  const l = connLabel(dev.conn);
  const connected = dev.conn.kind === 'connected';

  const doExport = () => {
    const blob = new Blob([exportAll()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ea75-studio-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    device.log('ok', 'Exported settings, presets, palettes and profiles.');
  };
  const doImport = async (f: File | undefined) => {
    if (!f) return;
    try { device.log('ok', importAll(await f.text())); } catch (e) { device.log('error', `Import failed: ${(e as Error).message}`); }
  };

  return (
    <header className="topbar">
      <div className="brand">
        <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden>
          <rect x="1" y="5" width="24" height="16" rx="4" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <rect x="5" y="9" width="4" height="3" rx="1" fill="var(--accent)" />
          <rect x="11" y="9" width="4" height="3" rx="1" fill="currentColor" opacity=".55" />
          <rect x="17" y="9" width="4" height="3" rx="1" fill="currentColor" opacity=".55" />
          <rect x="7" y="14.5" width="12" height="3" rx="1" fill="currentColor" opacity=".55" />
        </svg>
        <span><b>EA75</b> Studio</span>
      </div>

      <div className="topbar-mid">
        <motion.div className={`conn conn-${l.tone}`} layout title={dev.conn.kind === 'error' ? dev.conn.message : undefined}>
          <span className="conn-dot" />
          <Icon name={l.icon} size={16} />
          <span>{l.text}</span>
        </motion.div>
        {!connected && dev.conn.kind !== 'unsupported' && (
          <>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => device.requestConnect()}>
              <Icon name="usb" size={16} /> Connect
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => device.connectDemo()} title="Try every page with a simulated keyboard">
              Demo mode
            </button>
          </>
        )}
        {connected && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => device.disconnect()}>Disconnect</button>
        )}
      </div>

      <div className="topbar-right">
        <IconButton label="Undo (Ctrl+Z)" onClick={undo} disabled={!canUndo}><Icon name="undo" /></IconButton>
        <IconButton label="Redo (Ctrl+Y)" onClick={redo} disabled={!canRedo}><Icon name="redo" /></IconButton>
        <span className="sep" />
        <IconButton label="Import settings (JSON)" onClick={() => file.current?.click()}><Icon name="upload" /></IconButton>
        <IconButton label="Export settings (JSON)" onClick={doExport}><Icon name="download" /></IconButton>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { void doImport(e.target.files?.[0]); e.target.value = ''; }} />
      </div>

      <AnimatePresence>
        {dev.busy && (
          <motion.div className="busy" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.div className="busy-bar" animate={{ scaleX: dev.progress ?? 0.3 }} transition={{ ease: 'linear', duration: 0.12 }} />
            <span className="busy-label">{dev.busy}{dev.progress !== null ? `, ${Math.round(dev.progress * 100)}%` : ''}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

function Sidebar({ tab }: { tab: Tab }) {
  const [logOpen, setLogOpen] = useState(false);
  const groups = [...new Set(NAV.map((n) => n.group))];
  return (
    <nav className="sidebar" aria-label="Sections">
      {groups.map((g) => (
        <div key={g} className="nav-group">
          <span className="nav-title">{g}</span>
          {NAV.filter((n) => n.group === g).map((n) => (
            <button
              key={n.id}
              type="button"
              className={`nav-item${tab === n.id ? ' is-on' : ''}`}
              aria-current={tab === n.id ? 'page' : undefined}
              onClick={() => editUi({ tab: n.id })}
            >
              {tab === n.id && <motion.span layoutId="nav-pill" className="nav-pill" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
              <Icon name={n.icon} />
              <span>{n.label}</span>
            </button>
          ))}
        </div>
      ))}
      <div className="sidebar-foot">
        <button type="button" className="nav-item" onClick={() => setLogOpen(!logOpen)} aria-expanded={logOpen}>
          <Icon name="info" />
          <span>Activity log</span>
        </button>
      </div>
      <AnimatePresence>{logOpen && <LogDrawer onClose={() => setLogOpen(false)} />}</AnimatePresence>
    </nav>
  );
}

function LogDrawer({ onClose }: { onClose: () => void }) {
  const { log } = useDevice();
  const end = useRef<HTMLDivElement>(null);
  const calm = useReducedMotion(); // reduced motion: fades only, no movement or size change
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [log.length]);
  return (
    <motion.aside className="log" initial={{ x: calm ? 0 : -12, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={calm ? { opacity: 0 } : { x: -12, opacity: 0 }}>
      <header>
        <h2>Activity</h2>
        <IconButton label="Close log" onClick={onClose}><Icon name="close" /></IconButton>
      </header>
      <div className="log-body mono">
        {log.length === 0 && <p className="hint">Nothing sent yet.</p>}
        {log.map((e, i) => (
          <div key={i} className={`log-line log-${e.level}`}>
            <time>{new Date(e.t).toLocaleTimeString()}</time> {e.text}
          </div>
        ))}
        <div ref={end} />
      </div>
    </motion.aside>
  );
}

function ConnBanner() {
  const { conn } = useDevice();
  if (conn.kind === 'unsupported') {
    return (
      <div className="banner banner-err" role="alert">
        <Icon name="warn" />
        <div><b>This browser can't talk to USB keyboards.</b> Open this page in Chrome or Edge on a desktop. WebHID is how the app reaches the keyboard.</div>
      </div>
    );
  }
  if (conn.kind === 'wireless') {
    return (
      <div className="banner banner-warn" role="status">
        <Icon name="wireless" />
        <div>
          <b>The keyboard is on its 2.4G receiver.</b> Settings need the USB cable. Plug the keyboard in with the cable, then press Connect.
          You can keep editing here; nothing is sent until the cable is in.
        </div>
      </div>
    );
  }
  if (conn.kind === 'error') {
    return (
      <div className="banner banner-err" role="alert">
        <Icon name="warn" />
        <div><b>Couldn't open the keyboard.</b> {conn.message} Close the official driver app if it is running (only one program can hold the keyboard), then try Connect again.</div>
      </div>
    );
  }
  return null;
}

function Toasts() {
  const calm = useReducedMotion(); // reduced motion: fades only, no movement or size change
  const { log } = useDevice();
  const [shown, setShown] = useState<number | null>(null);
  const last = log[log.length - 1];
  useEffect(() => {
    if (!last || last.level === 'info') return;
    setShown(last.t);
    const t = setTimeout(() => setShown(null), last.level === 'error' ? 7000 : 3200);
    return () => clearTimeout(t);
  }, [last]);
  return (
    <div className="toasts" aria-live="polite">
      <AnimatePresence>
        {shown && last && last.t === shown && (
          <motion.div
            key={last.t}
            className={`toast toast-${last.level}`}
            initial={calm ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={calm ? { opacity: 0 } : { opacity: 0, y: 8 }}
          >
            <Icon name={last.level === 'ok' ? 'check' : last.level === 'error' ? 'warn' : 'info'} />
            <span>{last.text}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
