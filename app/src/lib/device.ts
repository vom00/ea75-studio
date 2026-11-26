// Connection, send queue and live-frame streaming. WebHID in Chrome/Edge; a simulated keyboard for demo mode.
import { useSyncExternalStore } from 'react';
import { CMD_USAGE_PAGE, DONGLE_PID, DONGLE_VID, LCD_USAGE_PAGE, Op, PACKET_LEN, USB_PID, USB_VID } from '../protocol/constants.ts';
import { BlockedCommandError } from '../protocol/guard.ts';
import { AckError, Runner } from '../protocol/runner.ts';
import type { HidLink } from '../protocol/runner.ts';
import { streamFrameTx } from '../protocol/packets.ts';
import type { RGB } from '../protocol/packets.ts';
import type { Transaction, TxResult } from '../protocol/transaction.ts';

export type ConnState =
  | { kind: 'unsupported' }
  | { kind: 'disconnected' }
  | { kind: 'connecting' }
  | { kind: 'connected'; product: string; hasLcd: boolean; demo: boolean }
  | { kind: 'wireless' }
  | { kind: 'error'; message: string };

export interface LogEntry { t: number; level: 'info' | 'ok' | 'warn' | 'error'; text: string }
export interface DeviceSnapshot { conn: ConnState; busy: string | null; progress: number | null; streaming: boolean; log: LogEntry[] }

const FILTERS: HIDDeviceFilter[] = [
  { vendorId: USB_VID, productId: USB_PID, usagePage: CMD_USAGE_PAGE },
  { vendorId: USB_VID, productId: USB_PID, usagePage: LCD_USAGE_PAGE },
  { vendorId: DONGLE_VID, productId: DONGLE_PID },
];

const hasPage = (d: HIDDevice, page: number) => d.collections?.some((c) => c.usagePage === page) ?? false;

function webLink(cmd: HIDDevice, lcd: HIDDevice | null): HidLink {
  return {
    sendFeature: (data) => cmd.sendFeatureReport(0, data as BufferSource),
    async receiveFeature() {
      const v = await cmd.receiveFeatureReport(0);
      let b = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
      if (b.length > PACKET_LEN) b = b.subarray(b.length - PACKET_LEN); // some platforms include the report ID
      return b.slice(0, PACKET_LEN);
    },
    writePage: lcd ? (d) => lcd.sendReport(0, d as BufferSource) : undefined,
    readPageAck: lcd
      ? (ms) => new Promise((resolve) => {
          const timer = setTimeout(() => { lcd.removeEventListener('inputreport', on); resolve(null); }, ms);
          const on = (e: HIDInputReportEvent) => {
            clearTimeout(timer);
            lcd.removeEventListener('inputreport', on);
            resolve(new Uint8Array(e.data.buffer));
          };
          lcd.addEventListener('inputreport', on);
        })
      : undefined,
  };
}

/** A keyboard simulation that answers like the real one (acks, data checksum in the commit reply, 04 F5 table). */
export function demoLink(): HidLink {
  let last = new Uint8Array(PACKET_LEN);
  let sum = 0;
  let expect = 0; // data packets still announced by the last header
  let readQueue: Uint8Array[] = [];
  let lastCmd = false;
  const table = new Uint8Array(9 * PACKET_LEN);
  return {
    async sendFeature(d) {
      const b = Uint8Array.from(d);
      last = b;
      lastCmd = expect === 0 && b[0] === 0x04;
      if (expect > 0) { for (const v of b) sum += v; expect--; return; }
      if (b[0] !== 0x04) return;
      if (b[1] === Op.Begin || b[1] === Op.MacroBegin) sum = 0;
      else if (b[1] === Op.ReadPerKey) readQueue = [b, ...Array.from({ length: 9 }, (_, i) => table.slice(i * 64, i * 64 + 64))];
      // Screen pages arrive on the other interface (writePage), so only feature-channel headers announce data here.
      else if (b[1] !== Op.Commit && b[1] !== Op.Apply && b[1] !== Op.LcdUpload) expect = b[8] | (b[9] << 8);
    },
    async receiveFeature() {
      if (readQueue.length) {
        const r = readQueue.shift()!.slice();
        if (r[0] === 0x04 && r[1] === Op.ReadPerKey) r[3] = 1;
        return r;
      }
      const r = last.slice();
      if (lastCmd) {
        r[3] = 1;
        if (r[1] === Op.Commit) { r[4] = sum & 0xff; r[5] = (sum >> 8) & 0xff; sum = 0; }
      }
      return r;
    },
    async writePage() { await new Promise((r) => setTimeout(r, 4)); },
    async readPageAck() { return new Uint8Array([1]); },
  };
}

class DeviceManager {
  private snap: DeviceSnapshot = { conn: { kind: 'disconnected' }, busy: null, progress: null, streaming: false, log: [] };
  private listeners = new Set<() => void>();
  private runner: Runner | null = null;
  private devices: HIDDevice[] = [];
  private pendingFrame: Map<number, RGB> | null = null;
  private frameLoop: Promise<void> | null = null;

  constructor() {
    if (typeof navigator === 'undefined' || !('hid' in navigator)) {
      this.snap = { ...this.snap, conn: { kind: 'unsupported' } };
      return;
    }
    navigator.hid.addEventListener('disconnect', (e) => {
      if (this.devices.includes(e.device)) this.lost('Keyboard disconnected.');
    });
    navigator.hid.addEventListener('connect', () => { void this.autoConnect(); });
  }

  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getSnapshot = () => this.snap;
  private set(p: Partial<DeviceSnapshot>) { this.snap = { ...this.snap, ...p }; this.listeners.forEach((l) => l()); }

  log(level: LogEntry['level'], text: string) {
    this.set({ log: [...this.snap.log.slice(-199), { t: Date.now(), level, text }] });
  }

  /** Live frames go out many times a second; logging each one would re-render the whole app per frame. */
  private runnerLog = (l: string) => { if (!l.includes('Live frame')) this.log('info', l); };

  get connected() { return this.snap.conn.kind === 'connected'; }

  /** Reconnects to a keyboard this browser already has permission for (no prompt). */
  async autoConnect() {
    if (this.snap.conn.kind === 'unsupported' || this.connected) return;
    const granted = await navigator.hid.getDevices();
    if (granted.length) await this.use(granted);
  }

  /** Opens the browser's device chooser (must run from a click). */
  async requestConnect() {
    if (this.snap.conn.kind === 'unsupported') return;
    try {
      const picked = await navigator.hid.requestDevice({ filters: FILTERS });
      if (!picked.length) return;
      const all = await navigator.hid.getDevices();
      await this.use(all.length ? all : picked);
    } catch (e) {
      this.set({ conn: { kind: 'error', message: String((e as Error).message ?? e) } });
    }
  }

  private async use(devs: HIDDevice[]) {
    const usb = devs.filter((d) => d.vendorId === USB_VID && d.productId === USB_PID);
    const cmd = usb.find((d) => hasPage(d, CMD_USAGE_PAGE));
    if (!cmd) {
      const dongle = devs.some((d) => d.vendorId === DONGLE_VID && d.productId === DONGLE_PID);
      this.set({ conn: dongle ? { kind: 'wireless' } : { kind: 'disconnected' } });
      if (dongle) this.log('warn', 'Only the 2.4G receiver is visible. Plug in the USB cable to change settings.');
      return;
    }
    this.set({ conn: { kind: 'connecting' } });
    const lcd = usb.find((d) => hasPage(d, LCD_USAGE_PAGE)) ?? null;
    try {
      if (!cmd.opened) await cmd.open();
      if (lcd && !lcd.opened) await lcd.open();
    } catch (e) {
      this.set({ conn: { kind: 'error', message: `Could not open the keyboard: ${(e as Error).message}` } });
      return;
    }
    this.devices = [cmd, ...(lcd ? [lcd] : [])];
    this.runner = new Runner(webLink(cmd, lcd), { log: this.runnerLog });
    this.set({ conn: { kind: 'connected', product: cmd.productName || 'EA75 Max', hasLcd: !!lcd, demo: false } });
    this.log('ok', `Connected to ${cmd.productName || 'EA75 Max'} over USB${lcd ? ' (screen interface ready)' : ''}.`);
  }

  connectDemo() {
    this.devices = [];
    this.runner = new Runner(demoLink(), { delayMs: 2, log: this.runnerLog });
    this.set({ conn: { kind: 'connected', product: 'Demo keyboard', hasLcd: true, demo: true } });
    this.log('ok', 'Demo mode: nothing is sent to a real keyboard.');
  }

  async disconnect() {
    this.stopStream();
    for (const d of this.devices) { try { await d.close(); } catch { /* already gone */ } }
    this.devices = [];
    this.runner = null;
    this.set({ conn: { kind: 'disconnected' }, busy: null, progress: null });
  }

  private lost(msg: string) {
    this.devices = [];
    this.runner = null;
    this.pendingFrame = null;
    this.set({ conn: { kind: 'disconnected' }, busy: null, progress: null, streaming: false });
    this.log('warn', msg);
  }

  /** Sends transactions in order. Returns null (and logs) when not connected or refused. */
  async send(label: string, txs: Transaction[], opts: { quiet?: boolean } = {}): Promise<TxResult[] | null> {
    if (!this.runner) { this.log('warn', `${label}: connect the keyboard first.`); return null; }
    this.set({ busy: label, progress: 0 });
    let total = 0, done = 0;
    for (const t of txs) total += t.steps.length;
    try {
      const out: TxResult[] = [];
      for (const tx of txs) {
        const base = done;
        out.push(await this.runner.run(tx, { onProgress: (d) => this.set({ progress: total ? (base + d) / total : null }) }));
        done += tx.steps.length;
      }
      if (!opts.quiet) this.log('ok', `${label}: done.`);
      return out;
    } catch (e) {
      if (e instanceof BlockedCommandError) this.log('error', e.message);
      else this.log('error', `${label}: ${(e as Error).message ?? e}`);
      return null;
    } finally {
      this.set({ busy: null, progress: null });
    }
  }

  // ---------------------------------------------------------------- live frames

  /** Shows colors on the keyboard immediately (04 20 stream, not stored). Frames are dropped while one is in flight. */
  pushFrame(colors: Map<number, RGB>) {
    if (!this.runner || this.snap.busy) return;
    this.pendingFrame = colors;
    if (!this.snap.streaming) this.set({ streaming: true });
    if (!this.frameLoop) this.frameLoop = this.drain();
  }

  private async drain() {
    let refused = 0;
    try {
      while (this.pendingFrame && this.runner) {
        const f = this.pendingFrame;
        this.pendingFrame = null;
        try {
          await this.runner.run(streamFrameTx(f));
          refused = 0;
        } catch (e) {
          // The keyboard now and then refuses a frame (status 0, seen on the device); the next frame replaces it.
          if (!(e instanceof AckError) || ++refused >= 10) throw e;
        }
      }
    } catch (e) {
      this.log('error', `Live preview stopped: ${(e as Error).message ?? e}`);
    } finally {
      this.frameLoop = null;
    }
  }

  stopStream() {
    this.pendingFrame = null;
    if (this.snap.streaming) this.set({ streaming: false });
  }
}

export const device = new DeviceManager();
// Dev builds only: reachable from the console for debugging.
if (import.meta.env?.DEV) (globalThis as unknown as { __ea75: DeviceManager }).__ea75 = device;
export const useDevice = () => useSyncExternalStore(device.subscribe, device.getSnapshot, device.getSnapshot);
