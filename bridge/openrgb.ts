// A small OpenRGB SDK client over TCP. One request at a time; every packet goes through codec.ts, which refuses
// anything off its list. It never sends SaveMode, so nothing it does is written into a device's own memory.
import net from 'node:net';
import {
  CLIENT_PROTOCOL, HEADER, PKT, clientName, controllerRequest, countRequest, readController, readHeader,
  restoreModePacket, restoreNeedsColors, setCustomMode, updateLeds, versionRequest,
} from './codec.ts';
import type { Controller, RGB, Snapshot } from './codec.ts';

interface Waiting { id: number; dev: number; resolve: (body: Buffer) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }

export interface ByteOrderCheck { raw: string; littleEndian: number; bigEndian: number }

export class OpenRGB {
  socket: net.Socket | null = null;
  buf: Buffer = Buffer.alloc(0);
  waiting: Waiting | null = null;
  chain: Promise<unknown> = Promise.resolve();
  /** The version both sides speak: min(server, CLIENT_PROTOCOL). */
  version = 0;
  serverVersion = 0;
  byteOrder: ByteOrderCheck | null = null;
  /** Bumped when OpenRGB says its device list changed; device indices from before are stale. */
  listGeneration = 0;
  /** Packet ids written to the socket, in order (shown in the bridge log and checked by the tests). */
  sent: number[] = [];
  onListChanged: () => void = () => {};
  onClose: (why: string) => void = () => {};

  async connect(port = 6742, host = '127.0.0.1', name = 'EA75 Studio'): Promise<void> {
    const socket = await new Promise<net.Socket>((resolve, reject) => {
      const s = net.connect({ host, port });
      const fail = (e: Error) => { s.destroy(); reject(e); };
      s.setTimeout(3000, () => fail(new Error(`no answer from ${host}:${port}`)));
      s.once('error', fail);
      s.once('connect', () => { s.setTimeout(0); s.off('error', fail); resolve(s); });
    });
    this.socket = socket;
    socket.setNoDelay(true);
    socket.on('data', (d: Buffer) => this.receive(d));
    socket.on('error', () => { /* 'close' follows */ });
    socket.on('close', () => {
      this.socket = null;
      if (this.waiting) { clearTimeout(this.waiting.timer); this.waiting.reject(new Error('OpenRGB closed the connection')); this.waiting = null; }
      this.onClose('OpenRGB closed the connection');
    });

    // Protocol 0 servers do not answer this; then the version is 0.
    try {
      const body = await this.request(0, PKT.REQUEST_PROTOCOL_VERSION, versionRequest(), 1000);
      this.byteOrder = { raw: body.subarray(0, 4).toString('hex'), littleEndian: body.readUInt32LE(0), bigEndian: body.readUInt32BE(0) };
      if (this.byteOrder.littleEndian > 1000) {
        this.close();
        throw new Error(`OpenRGB's version reply ${this.byteOrder.raw} does not read as little-endian; stopping before anything is sent`);
      }
      this.serverVersion = this.byteOrder.littleEndian;
    } catch (e) {
      if (!this.socket) throw e;
      this.serverVersion = 0;
    }
    this.version = Math.min(this.serverVersion, CLIENT_PROTOCOL);
    this.write(clientName(name));
  }

  get connected() { return this.socket !== null; }

  close() { this.socket?.destroy(); this.socket = null; }

  private write(pkt: Buffer) {
    if (!this.socket) throw new Error('not connected to OpenRGB');
    this.sent.push(pkt.readUInt32LE(8));
    this.socket.write(pkt);
  }

  private receive(d: Buffer) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    for (;;) {
      let h;
      try { h = readHeader(this.buf); } catch (e) { this.close(); this.onClose((e as Error).message); return; }
      if (!h || this.buf.length < HEADER + h.size) return;
      const body = Buffer.from(this.buf.subarray(HEADER, HEADER + h.size));
      this.buf = this.buf.subarray(HEADER + h.size);
      if (h.id === PKT.DEVICE_LIST_UPDATED) { this.listGeneration++; this.onListChanged(); continue; }
      const w = this.waiting;
      if (w && w.id === h.id && w.dev === h.dev) {
        clearTimeout(w.timer);
        this.waiting = null;
        w.resolve(body);
      }
    }
  }

  /** Sends one packet and waits for the reply with the same packet id and device. Requests run one at a time. */
  private request(dev: number, id: number, pkt: Buffer, timeoutMs = 3000): Promise<Buffer> {
    const run = () => new Promise<Buffer>((resolve, reject) => {
      const timer = setTimeout(() => { this.waiting = null; reject(new Error(`OpenRGB did not answer packet ${id}`)); }, timeoutMs);
      this.waiting = { id, dev, resolve, reject, timer };
      try { this.write(pkt); } catch (e) { clearTimeout(timer); this.waiting = null; reject(e as Error); }
    });
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => {});
    return p;
  }

  /** Runs after any pending request, so writes keep their order relative to replies. */
  private after(fn: () => void): Promise<void> {
    const p = this.chain.then(fn, fn);
    this.chain = p.catch(() => {});
    return p;
  }

  async count(): Promise<number> {
    return (await this.request(0, PKT.REQUEST_CONTROLLER_COUNT, countRequest())).readUInt32LE(0);
  }

  async controller(index: number): Promise<Controller> {
    const body = await this.request(index, PKT.REQUEST_CONTROLLER_DATA, controllerRequest(index, this.version));
    return readController(body, this.version);
  }

  /** The whole list; starts again if OpenRGB changes its list while this runs. */
  async list(): Promise<Controller[]> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const gen = this.listGeneration;
      const n = await this.count();
      const out: Controller[] = [];
      for (let i = 0; i < n; i++) out.push(await this.controller(i));
      if (gen === this.listGeneration) return out;
    }
    throw new Error('OpenRGB kept changing its device list');
  }

  /** Switches the device to its direct (or custom) mode and sets every LED. */
  show(index: number, colors: readonly RGB[]) {
    return this.after(() => { this.write(setCustomMode(index)); this.write(updateLeds(index, colors)); });
  }

  /**
   * Puts back what the device had before the bridge changed it: first its colours (while it is still in the direct
   * mode the bridge set, so OpenRGB holds the old colours again), then its mode and settings, then, for a per-LED
   * mode, the colours once more so the device shows them in that mode.
   */
  restore(index: number, s: Snapshot) {
    return this.after(() => {
      this.write(updateLeds(index, s.colors));
      this.write(restoreModePacket(s, index));
      if (restoreNeedsColors(s)) this.write(updateLeds(index, s.colors));
    });
  }
}
